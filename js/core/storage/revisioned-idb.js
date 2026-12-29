import { ANSWER_LIMIT, REVISIONED_STORES } from '../idb-store.js';
import { sameState } from '../plain-state.js';
import { instanceModuleIds } from '../redact.js';
import { uid } from '../uid.js';

const [projects, instances, receipts] = REVISIONED_STORES;

/** @typedef {import('./storage-adapter.js').CommitRequest} CommitRequest */
/** @typedef {import('./storage-adapter.js').ProjectStructure} ProjectStructure */
/** @typedef {{ incarnation: string, writable: boolean, structure: { revision: string, value: ProjectStructure }, deleted?: boolean }} ProjectRecord */

/**
 * Wait for the transaction's terminal event. Request success alone does not
 * establish that all writes landed. A timed-out transaction can still finish
 * and make its receipt available later.
 * @template T
 * @param {() => Promise<IDBDatabase>} open
 * @param {IDBTransactionMode} mode
 * @param {(tx: IDBTransaction) => Promise<T>} work
 * @param {number} limit
 * @returns {Promise<T>}
 */
async function transact(open, mode, work, limit) {
  let timer;
  let expired = false;
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => {
      expired = true;
      reject(new DOMException('IndexedDB did not confirm the transaction', 'TimeoutError'));
    }, limit);
  });
  const result = open().then(db => {
    if (expired) throw new DOMException('IndexedDB opened too late', 'TimeoutError');
    const tx = db.transaction(REVISIONED_STORES, mode);
    return new Promise((resolve, reject) => {
      let value;
      let error;
      tx.oncomplete = () => resolve(value);
      tx.onabort = () => reject(error ?? tx.error ?? new DOMException('IndexedDB transaction aborted', 'AbortError'));
      work(tx).then(result => { value = result; }, err => {
        error = err;
        try { tx.abort(); } catch { /* the terminal event is already queued */ }
      });
    });
  });
  try {
    return await Promise.race([result, deadline]);
  } finally {
    clearTimeout(timer);
  }
}

/** @param {IDBRequest} request */
function read(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/** @param {ProjectStructure} value */
function members(value) { return instanceModuleIds(value.phases); }

/**
 * Validate proposed membership before a structure can enter the store.
 * Legacy imports can contain empty phases represented by null.
 * @param {ProjectStructure} value
 * @returns {Map<string, string>|null}
 */
function proposedMembers(value) {
  const phases = value.phases ?? {};
  if (typeof phases !== 'object' || Array.isArray(phases)) return null;
  const result = new Map();
  for (const phase of Object.values(phases)) {
    if (phase == null) continue;
    if (!Array.isArray(phase)) return null;
    for (const item of phase) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
      const { instanceId, moduleId } = item;
      if (typeof instanceId !== 'string' || typeof moduleId !== 'string' || result.has(instanceId)) return null;
      result.set(instanceId, moduleId);
    }
  }
  return result;
}

/**
 * Attach the revisioned records to an already opened local database.
 * @param {() => Promise<IDBDatabase>} open
 * @param {string} namespace
 * @param {() => number} [limit]
 */
export function createRevisionedStore(open, namespace, limit = () => ANSWER_LIMIT) {
  const run = (mode, work) => transact(open, mode, work, limit());

  return {
    /**
     * Read the structure and selected instance states at the same instant.
     * @param {string} projectId
     * @param {string[]} [instanceIds]
     * @returns {Promise<import('./storage-adapter.js').RevisionedProject>}
     */
    read(projectId, instanceIds) {
      return run('readonly', async tx => {
        const key = [namespace, projectId];
        const project = await read(tx.objectStore(projects).get(key));
        if (!project || project.deleted) return { status: 'missing' };
        const selection = instanceIds && new Set(instanceIds);
        const ids = [...members(project.structure.value).keys()].filter(id => !selection || selection.has(id));
        const store = tx.objectStore(instances);
        const states = await Promise.all(ids.map(async id => [id, await read(store.get([...key, id]))]));
        return { status: 'current', projectId, incarnation: project.incarnation, writable: project.writable,
          structure: project.structure, instances: new Map(states) };
      });
    },

    /**
     * Initialize a legacy snapshot at most once, including across adapters.
     * A stored tombstone takes precedence over a stale legacy snapshot.
     * @param {string} projectId
     * @param {ProjectStructure} value
     * @param {Record<string, object>} states
     * @param {boolean} writable
     */
    seed(projectId, value, states, writable) {
      return run('readwrite', async tx => {
        const key = [namespace, projectId];
        const store = tx.objectStore(projects);
        if (await read(store.get(key))) return;
        const stateStore = tx.objectStore(instances);
        store.add({ incarnation: uid(), writable, structure: { revision: uid(), value } }, key);
        for (const id of members(value).keys()) {
          stateStore.add({ revision: uid(), value: Object.hasOwn(states, id) ? states[id] ?? null : null }, [...key, id]);
        }
      });
    },

    /**
     * Check preconditions, write all requested changes, and store the receipt
     * in one transaction covering the same stores as the read.
     * @param {CommitRequest} request
     * @returns {Promise<import('./storage-adapter.js').CommitOutcome>}
     */
    async commit(request) {
      try {
        return await run('readwrite', tx => commitInTransaction(tx, namespace, request));
      } catch (error) {
        return { status: error?.name === 'TimeoutError' ? 'unconfirmed' : 'conflict' };
      }
    },

    /**
     * Look up a receipt independently of the current lifecycle or revision.
     * @param {string} projectId
     * @param {string} incarnation
     * @param {string} operationId
     * @returns {Promise<import('./storage-adapter.js').CommittedProject|null>}
     */
    receipt(projectId, incarnation, operationId) {
      return run('readonly', async tx => (await read(
        tx.objectStore(receipts).get([namespace, projectId, incarnation, operationId]),
      )) ?? null);
    },
  };
}

/** @param {IDBTransaction} tx @param {string} namespace @param {CommitRequest} request */
async function commitInTransaction(tx, namespace, request) {
  const key = [namespace, request.projectId];
  const receiptKey = [...key, request.incarnation, request.operationId];
  const receiptStore = tx.objectStore(receipts);
  const known = await read(receiptStore.get(receiptKey));
  if (known) return known;

  const projectStore = tx.objectStore(projects);
  /** @type {ProjectRecord|undefined} */
  const project = await read(projectStore.get(key));
  if (!project || project.deleted) return { status: 'missing' };
  if (project.incarnation !== request.incarnation) return { status: 'conflict' };
  if (!project.writable) return { status: 'read_only' };
  if (request.structure && request.structure.expectedRevision !== project.structure.revision) {
    return { status: 'conflict' };
  }

  const before = members(project.structure.value);
  const after = request.structure ? proposedMembers(request.structure.value) : before;
  if (!after) return { status: 'conflict' };
  const changes = new Map(request.instances.map(change => [change.instanceId, change]));
  if (changes.size !== request.instances.length) return { status: 'conflict' };
  for (const [id, moduleId] of before) {
    if (after.has(id) && after.get(id) !== moduleId) return { status: 'conflict' };
  }

  const store = tx.objectStore(instances);
  const previous = new Map(await Promise.all([...changes.keys()].map(async id => [id, await read(store.get([...key, id]))])));
  for (const [id, change] of changes) {
    const current = previous.get(id);
    if (!after.has(id)) return { status: 'conflict' };
    if (before.has(id) ? !current || current.revision !== change.expectedRevision : current || change.expectedRevision !== null) {
      return { status: 'conflict' };
    }
  }

  const structure = request.structure && !sameState(project.structure.value, request.structure.value)
    ? { revision: uid(), value: request.structure.value }
    : project.structure;
  /** @type {import('./storage-adapter.js').CommittedProject} */
  const result = {
    status: 'committed', operationId: request.operationId, structureRevision: structure.revision,
    instanceRevisions: new Map(), instanceViews: new Map(),
  };
  if (structure !== project.structure) projectStore.put({ ...project, structure }, key);
  for (const id of before.keys()) if (!after.has(id)) store.delete([...key, id]);
  for (const [id, change] of changes) {
    const record = instanceChange(previous.get(id), change);
    store.put({ revision: record.revision, value: record.value }, [...key, id]);
    result.instanceRevisions.set(id, record.revision);
    result.instanceViews.set(id, record.view);
  }
  for (const id of after.keys()) {
    if (!before.has(id) && !changes.has(id)) store.add({ revision: uid(), value: null }, [...key, id]);
  }
  receiptStore.add(result, receiptKey);
  return result;
}

/** @param {{revision: string, value: object|null}|undefined} previous @param {CommitRequest['instances'][number]} change */
function instanceChange(previous, change) {
  const { value, view } = change;
  if (!view) {
    return { revision: previous && sameState(previous.value, value) ? previous.revision : uid(), value, view: {} };
  }

  const oldContent = previous?.value == null ? null : { ...previous.value };
  const content = value === null ? null : { ...value };
  const views = new Map();
  for (const key of view.keys) {
    if (oldContent && Object.hasOwn(oldContent, key)) {
      views.set(key, oldContent[key]);
      delete oldContent[key];
    }
    if (content) delete content[key];
    if (Object.hasOwn(view.changed, key)) views.set(key, view.changed[key]);
  }
  for (const key of view.removed) views.delete(key);

  const revision = previous && sameState(oldContent, content) ? previous.revision : uid();
  const savedView = content === null ? {} : Object.fromEntries(views);
  return { revision, value: content === null ? null : { ...content, ...savedView }, view: savedView };
}
