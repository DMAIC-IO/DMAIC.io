import { ANSWER_LIMIT, REVISIONED_STORES } from '../idb-store.js';
import { sameState } from '../plain-state.js';
import { instanceModuleIds } from '../redact.js';
import { uid } from '../uid.js';
import { projectStructure } from './storage-adapter.js';

const [projects, instances, receipts] = REVISIONED_STORES;

/** @typedef {import('./storage-adapter.js').CommitRequest} CommitRequest */
/** @typedef {import('./storage-adapter.js').ProjectStructure} ProjectStructure */
/** @typedef {import('./storage-adapter.js').ProjectEntry} ProjectEntry */
/** @typedef {import('./storage-adapter.js').ProjectReplacement} ProjectReplacement */
/** @typedef {import('./storage-adapter.js').ExpectedProjects} ExpectedProjects */
/** @typedef {import('./storage-adapter.js').CommitOutcome} CommitOutcome */
/** @typedef {{ incarnation: string, writable: boolean, structure: { revision: string, value: ProjectStructure }, entry?: ProjectEntry, unassignedStates?: Record<string, object>, deleted?: boolean }} ProjectRecord */
/** @typedef {import('./storage-adapter.js').ImportedSettings} ImportedSettings */
/** @typedef {{ order?: string[], migration?: Array<[string, string]>, settingsImport?: ImportedSettings }} NamespaceRecord */

/**
 * Rebuild the export-shaped project from one confirmed store snapshot.
 * @param {Extract<import('./storage-adapter.js').RevisionedProject, {status: 'current'}>} snapshot
 * @returns {import('./storage-adapter.js').ProjectDoc}
 */
export function revisionedProjectDoc(snapshot) {
  const states = [...snapshot.instances].filter(([, state]) => state.value !== null);
  return { ...snapshot.structure.value, moduleStates: {
    ...snapshot.unassignedStates, ...Object.fromEntries(states.map(([id, state]) => [id, state.value])),
  } };
}

/**
 * Wait for the transaction's terminal event. Request success alone does not
 * establish that all writes landed. A timed-out transaction can still finish
 * and make its receipt available later.
 * @template T
 * @param {() => Promise<IDBDatabase>} open
 * @param {IDBTransactionMode} mode
 * @param {(tx: IDBTransaction) => Promise<T>} work
 * @param {number} limit
 * @param {boolean} abortOnTimeout roll back an unanswered lifecycle transaction
 * @param {() => void} [beforeTransaction]
 * @returns {Promise<T>}
 */
async function transact(open, mode, work, limit, abortOnTimeout, beforeTransaction) {
  let timer;
  /** @type {IDBTransaction|undefined} */
  let tx;
  let expired = false;
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => {
      if (abortOnTimeout && tx) {
        try { tx.abort(); } catch { /* a finishing transaction can no longer abort */ }
        return; // the terminal event establishes whether this rolled back
      }
      expired = true;
      reject(new DOMException('IndexedDB did not confirm the transaction', 'TimeoutError'));
    }, limit);
  });
  const result = open().then(db => {
    if (expired) throw new DOMException('IndexedDB opened too late', 'TimeoutError');
    beforeTransaction?.();
    tx = db.transaction(REVISIONED_STORES, mode);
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
 * @param {() => IDBDatabase|null} [current] already-open connection for unload
 */
export function createRevisionedStore(open, namespace, limit = () => ANSWER_LIMIT, current = () => null) {
  /**
   * @template T
   * @param {IDBTransactionMode} mode
   * @param {(tx: IDBTransaction) => Promise<T>} work
   * @param {boolean} [abortOnTimeout]
   */
  const run = (mode, work, abortOnTimeout = false) => transact(open, mode, work, limit(), abortOnTimeout);
  const namespaceKey = [namespace];
  /** @param {string} id */
  const projectKey = id => [namespace, id];

  function registry() {
    return run('readonly', async tx => {
      const store = tx.objectStore(projects);
      const [meta, records] = await Promise.all([
        read(store.get(namespaceKey)), read(store.getAll(projectRange(namespace))),
      ]);
      const entries = records.filter(record => !record.deleted && record.entry).map(record => record.entry);
      const order = new Map((meta?.order ?? []).map((id, index) => [id, index]));
      entries.sort((a, b) => (order.get(a.id) ?? Infinity) - (order.get(b.id) ?? Infinity));
      return { entries, settingsImport: meta?.settingsImport ?? null };
    });
  }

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
        const states = await Promise.all(ids.map(async id => /** @type {const} */ ([id, await read(store.get([...key, id]))])));
        return { status: 'current', projectId, incarnation: project.incarnation, writable: project.writable,
          structure: project.structure, instances: new Map(states),
          ...(selection || !project.unassignedStates ? {} : { unassignedStates: project.unassignedStates }) };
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
        writeProject(tx, key, value, states, writable);
      });
    },

    /**
     * Check preconditions, write all requested changes, and store the receipt
     * in one transaction covering the same stores as the read.
     * @param {CommitRequest} request
     * @param {import('./storage-adapter.js').BeforeCommit} [beforeCommit]
     * @returns {Promise<CommitOutcome>}
     */
    async commit(request, beforeCommit) {
      let refused;
      try {
        return await transact(open, 'readwrite', tx => /** @type {Promise<CommitOutcome>} */ (
          new Promise(resolve => commitInTransaction(tx, namespace, request, resolve, beforeCommit))), limit(), request.abortOnTimeout === true, () => {
          refused = beforeCommit?.();
          if (refused) throw new DOMException('Submission no longer authorized', 'AbortError');
        });
      } catch (error) {
        if (refused) return { status: refused };
        return error?.name === 'AbortError' && !request.abortOnTimeout ? { status: 'conflict', aborted: true } : { status: 'unconfirmed' };
      }
    },

    /**
     * Start the read/write transaction on the unload stack. Each subsequent
     * read, validation and write is driven by an IndexedDB success callback.
     * @param {CommitRequest} request
     * @param {(outcome: CommitOutcome) => void} settled
     * @returns {boolean}
     */
    commitSync(request, settled) {
      let tx;
      try { tx = current()?.transaction(REVISIONED_STORES, 'readwrite'); } catch { return false; }
      if (!tx) return false;
      /** @type {CommitOutcome} */
      let outcome = { status: 'unconfirmed' };
      let reported = false;
      const finish = result => {
        if (reported) return;
        reported = true;
        clearTimeout(timer);
        settled(result);
      };
      const timer = setTimeout(() => finish({ status: 'unconfirmed' }), limit());
      tx.oncomplete = () => finish(outcome);
      tx.onabort = () => finish({ status: 'unconfirmed' });
      try { commitInTransaction(tx, namespace, request, result => { outcome = result; tx.commit?.(); }); }
      catch { tx.abort(); }
      return true;
    },

    registry,
    /** @returns {Promise<ProjectEntry[]>} */
    async list() { return (await registry()).entries; },

    /** @param {ProjectEntry} entry @param {ProjectStructure} value */
    create(entry, value) {
      return run('readwrite', async tx => {
        const store = tx.objectStore(projects);
        const key = projectKey(entry.id);
        const [previous, meta] = await Promise.all([read(store.get(key)), read(store.get(namespaceKey))]);
        if (previous?.deleted) throw staleProject();
        if (previous) return;
        writeProject(tx, key, value, {}, entry.status !== 'completed', entry);
        store.put({ ...meta, order: [...meta?.order ?? [], entry.id] }, namespaceKey);
      }, true);
    },

    /**
     * The opening snapshot and marker are installed together. Existing
     * projects and tombstones win over snapshots of a legacy namespace.
     * @param {ProjectReplacement[]} items
     * @param {Array<[string, string, string?]>} browserMetadata metadata pairs
     * optionally scoped to a project installed by this migration
     * @returns {Promise<Array<[string, string]>>} metadata from the winning migration
     */
    migrate(items, browserMetadata) {
      return run('readwrite', async tx => {
        const store = tx.objectStore(projects);
        const meta = await read(store.get(namespaceKey));
        if (meta?.migration) return meta.migration;
        const installed = await install(tx, namespace, items, undefined, true);
        const installedIds = new Set(installed);
        const migration = browserMetadata.filter(([, , id]) => id === undefined || installedIds.has(id))
          .map(([key, value]) => /** @type {[string, string]} */ ([key, value]));
        store.put({ ...meta, order: [...meta?.order ?? [], ...installed], migration }, namespaceKey);
        return migration;
      }, true);
    },

    /** @returns {Promise<Array<[string, string]>|null>} null until migration commits */
    migration() {
      return run('readonly', async tx => (await read(tx.objectStore(projects).get(namespaceKey)))?.migration ?? null);
    },

    /**
     * @param {ProjectReplacement[]} items @param {ExpectedProjects} [expected]
     * @param {{ beforeReplace?: () => void, settings?: { value: object,
     *   readBrowser: () => ReturnType<typeof import('./revisioned-settings.js').readBrowserSettings> } }} [options]
     * @returns {Promise<ImportedSettings|null>}
     */
    replace(items, expected, { beforeReplace, settings } = {}) {
      return run('readwrite', async tx => {
        const store = tx.objectStore(projects);
        /** @type {NamespaceRecord} */
        const meta = await read(store.get(namespaceKey)) ?? {};
        const installed = await install(tx, namespace, items, expected, false);
        beforeReplace?.();
        const browser = settings?.readBrowser();
        const previous = meta.settingsImport;
        const settingsImport = settings && {
          id: uid(),
          lineage: previous?.lineage ?? uid(),
          revision: (previous?.revision ?? 0) + 1,
          value: settings.value,
          browserBase: browser.value,
          browserEdits: browser.edits,
        };
        if (settingsImport || installed.length) store.put({
          ...meta,
          order: [...meta.order ?? [], ...installed],
          ...(settingsImport && { settingsImport }),
        }, namespaceKey);
        return settingsImport ?? null;
      }, true);
    },

    /** @param {string} id @param {ExpectedProjects} [expected] */
    remove(id, expected) {
      return run('readwrite', async tx => {
        const store = tx.objectStore(projects);
        const key = projectKey(id);
        const [previous, meta] = await Promise.all([read(store.get(key)), read(store.get(namespaceKey))]);
        if (!previous || previous.deleted) return;
        if (expected) await verifyExpected(tx, namespace, id, previous, expected.get(id));
        const stateStore = tx.objectStore(instances);
        for (const member of members(previous.structure.value).keys()) stateStore.delete([...key, member]);
        store.put({ incarnation: previous.incarnation, deleted: true }, key);
        store.put({ ...meta, order: (meta?.order ?? []).filter(entryId => entryId !== id) }, namespaceKey);
      }, true);
    },

    /** @param {string} id @param {string} incarnation @param {string} status */
    status(id, incarnation, status) {
      return run('readwrite', async tx => {
        const store = tx.objectStore(projects);
        const key = projectKey(id);
        const record = await read(store.get(key));
        if (record?.deleted || !record?.entry || record.incarnation !== incarnation) throw staleProject();
        store.put({ ...record, writable: status !== 'completed', entry: { ...record.entry, status } }, key);
      }, true);
    },

    /** @param {string} fromId @param {string} toId @param {boolean} after */
    reorder(fromId, toId, after) {
      return run('readwrite', async tx => {
        const store = tx.objectStore(projects);
        /** @type {NamespaceRecord} */
        const meta = await read(store.get(namespaceKey)) ?? {};
        const order = [...meta.order ?? []];
        if (!order.includes(fromId) || !order.includes(toId)) return;
        order.splice(order.indexOf(fromId), 1);
        order.splice(order.indexOf(toId) + Number(after), 0, fromId);
        store.put({ ...meta, order }, namespaceKey);
      }, true);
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

/** @param {string} namespace */
function projectRange(namespace) {
  return IDBKeyRange.bound([namespace], [namespace, []], true, true);
}

function staleProject() { return Object.assign(new Error('Project revisions changed'), { code: 'otherTab' }); }

/**
 * @param {IDBTransaction} tx
 * @param {string} namespace
 * @param {string} id
 * @param {ProjectRecord|undefined} record
 * @param {import('./storage-adapter.js').ExpectedProject|undefined} expected
 */
async function verifyExpected(tx, namespace, id, record, expected) {
  if (!expected || !record || record.deleted || record.incarnation !== expected.incarnation
      || record.structure.revision !== expected.structureRevision) throw staleProject();
  if (expected.requireWritable && !record.writable) {
    throw Object.assign(new Error('Project is completed'), { code: 'projectCompleted' });
  }
  const ids = [...members(record.structure.value).keys()];
  if (ids.length !== expected.instanceRevisions.size) throw staleProject();
  const stateStore = tx.objectStore(instances);
  await Promise.all(ids.map(async instanceId => {
    const instance = await read(stateStore.get([namespace, id, instanceId]));
    if (!instance || instance.revision !== expected.instanceRevisions.get(instanceId)) throw staleProject();
  }));
}

/**
 * @param {IDBTransaction} tx
 * @param {string[]} key
 * @param {ProjectStructure} value
 * @param {Record<string, object>} states
 * @param {boolean} writable
 * @param {ProjectEntry} [entry]
 */
function writeProject(tx, key, value, states, writable, entry) {
  const ids = members(value);
  const unassigned = Object.entries(states).filter(([id]) => !ids.has(id));
  const record = { incarnation: uid(), writable, structure: { revision: uid(), value }, entry: entry && entryWithStructure(entry, value) };
  tx.objectStore(projects).put(unassigned.length ? { ...record, unassignedStates: Object.fromEntries(unassigned) } : record, key);
  const stateStore = tx.objectStore(instances);
  for (const id of ids.keys()) {
    stateStore.put({ revision: uid(), value: Object.hasOwn(states, id) ? states[id] ?? null : null }, [...key, id]);
  }
}

/** @param {ProjectEntry} entry @param {ProjectStructure} structure */
function entryWithStructure(entry, structure) {
  const { projectMeta } = structure;
  return { ...entry, ...Object.fromEntries(['name', 'cycle', 'created', 'modified']
    .filter(key => typeof projectMeta?.[key] === 'string').map(key => [key, projectMeta[key]])) };
}

/**
 * @param {IDBTransaction} tx
 * @param {string} namespace
 * @param {ProjectReplacement[]} items
 * @param {ExpectedProjects|undefined} expectations
 * @param {boolean} onlyMissing
 */
async function install(tx, namespace, items, expectations, onlyMissing) {
  const store = tx.objectStore(projects);
  const ids = new Set(items.map(item => item.id));
  if (ids.size !== items.length) throw staleProject();
  const previous = new Map(await Promise.all([...new Set([...ids, ...expectations?.keys() ?? []])]
    .map(async id => /** @type {[string, ProjectRecord|undefined]} */ ([id, await read(store.get([namespace, id]))]))));
  if (expectations) {
    for (const [id, expectation] of expectations) await verifyExpected(tx, namespace, id, previous.get(id), expectation);
    for (const [id, record] of previous) if (record && !record.deleted && !expectations.has(id)) throw staleProject();
  }
  const installed = [];
  const stateStore = tx.objectStore(instances);
  for (const { id, doc, entry } of items) {
    const old = previous.get(id);
    if (onlyMissing && old) continue;
    const key = [namespace, id];
    const next = entry ?? (old?.deleted ? undefined : old?.entry);
    if (!next) throw staleProject();
    const structure = projectStructure(doc);
    if (!proposedMembers(structure)) throw staleProject();
    if (old && !old.deleted) {
      for (const member of members(old.structure.value).keys()) stateStore.delete([...key, member]);
    } else installed.push(id);
    writeProject(tx, key, structure, doc.moduleStates ?? {}, next.status !== 'completed', next);
  }
  return installed;
}

/** @param {IDBRequest} request @param {(result: any) => void} callback */
function onRead(request, callback) { request.onsuccess = () => callback(request.result); }

/**
 * @param {IDBTransaction} tx
 * @param {string} namespace
 * @param {CommitRequest} request
 * @param {(result: CommitOutcome) => void} settled
 * @param {import('./storage-adapter.js').BeforeCommit} [beforeCommit]
 */
function commitInTransaction(tx, namespace, request, settled, beforeCommit) {
  const key = [namespace, request.projectId];
  const receiptKey = [...key, request.incarnation, request.operationId];
  const receiptStore = tx.objectStore(receipts);
  onRead(receiptStore.get(receiptKey), known => {
    if (known) { settled(known); return; }
    onRead(tx.objectStore(projects).get(key), project => {
      if (!project || project.deleted) { settled({ status: 'missing' }); return; }
      if (project.incarnation !== request.incarnation) { settled({ status: 'conflict' }); return; }
      if (!project.writable) { settled({ status: 'read_only' }); return; }
      if (request.structure && request.structure.expectedRevision !== project.structure.revision) {
        settled({ status: 'conflict' }); return;
      }
      const store = tx.objectStore(instances);
      const previous = new Map();
      const ids = new Set([...(request.expectedInstances?.keys() ?? []), ...request.instances.map(change => change.instanceId)]);
      let remaining = ids.size;
      const write = () => {
        const refused = beforeCommit?.();
        settled(refused ? { status: refused } : writeCommit(tx, receiptStore, key, receiptKey, project, request, previous));
      };
      for (const instanceId of ids) {
        onRead(store.get([...key, instanceId]), record => {
          previous.set(instanceId, record);
          if (--remaining === 0) write();
        });
      }
      if (remaining === 0) write();
    });
  });
}

/**
 * @param {IDBTransaction} tx
 * @param {IDBObjectStore} receiptStore
 * @param {string[]} key
 * @param {string[]} receiptKey
 * @param {ProjectRecord} project
 * @param {CommitRequest} request
 * @param {Map<string, import('./storage-adapter.js').RevisionedInstance>} previous
 * @returns {CommitOutcome}
 */
function writeCommit(tx, receiptStore, key, receiptKey, project, request, previous) {
  const before = members(project.structure.value);
  const after = request.structure ? proposedMembers(request.structure.value) : before;
  if (!after) return { status: 'conflict' };
  const changes = new Map(request.instances.map(change => [change.instanceId, change]));
  if (changes.size !== request.instances.length) return { status: 'conflict' };
  for (const [id, moduleId] of before) {
    if (after.has(id) && after.get(id) !== moduleId) return { status: 'conflict' };
  }

  for (const [id, revision] of request.expectedInstances ?? []) {
    if (!before.has(id) || previous.get(id)?.revision !== revision) return { status: 'conflict' };
  }

  const store = tx.objectStore(instances);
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
  if (structure !== project.structure) {
    const entry = project.entry && entryWithStructure(project.entry, structure.value);
    const unassignedStates = project.unassignedStates && Object.fromEntries(Object.entries(project.unassignedStates)
      .filter(([id]) => !after.has(id)));
    tx.objectStore(projects).put({ ...project, structure, entry, unassignedStates }, key);
  }
  for (const id of before.keys()) if (!after.has(id)) store.delete([...key, id]);
  for (const [id, change] of changes) {
    const record = instanceChange(previous.get(id), change);
    store.put({ revision: record.revision, value: record.value }, [...key, id]);
    result.instanceRevisions.set(id, record.revision);
    result.instanceViews.set(id, record.view);
  }
  for (const id of after.keys()) {
    if (!before.has(id) && !changes.has(id)) {
      const revision = uid();
      store.add({ revision, value: null }, [...key, id]);
      result.instanceRevisions.set(id, revision);
    }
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
