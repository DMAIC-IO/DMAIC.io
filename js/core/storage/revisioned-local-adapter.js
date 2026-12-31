import { ANSWER_LIMIT, REVISIONED_PREFIX, currentRevisionedDB, openRevisionedDB } from '../idb-store.js';
import { DEFAULT_CYCLE, getCycle } from '../cycles/cycles.js';
import { cloneState, sameState } from '../plain-state.js';
import { instanceModuleIds } from '../redact.js';
import { uid } from '../uid.js';
import { projectMetadataKey, readItem, readProjectRoute, removeItem, storageKeys, writeAll, writeItem, writeProjectRoute } from './local-store.js';
import { readBrowserSettings, readRevisionedSettings, writeRevisionedSettings } from './revisioned-settings.js';
import { createRevisionedStore, revisionedProjectDoc } from './revisioned-idb.js';
import { StorageAdapter, committedInstanceValue, projectStructure } from './storage-adapter.js';

/** @typedef {import('./storage-adapter.js').ProjectEntry} ProjectEntry */
/** @typedef {import('./storage-adapter.js').ProjectDoc} ProjectDoc */
/** @typedef {import('./storage-adapter.js').ProjectStructure} ProjectStructure */
/** @typedef {import('./storage-adapter.js').ProjectReplacement} ProjectReplacement */
/** @typedef {import('./storage-adapter.js').CommitRequest} CommitRequest */
/** @typedef {import('./storage-adapter.js').CommitOutcome} CommitOutcome */
/** @typedef {import('./storage-adapter.js').CommittedProject} CommittedProject */
/** @typedef {import('./storage-adapter.js').ExpectedProjects} ExpectedProjects */
/** @typedef {import('./storage-adapter.js').ReplaceOptions} ReplaceOptions */
/** @typedef {import('./storage-adapter.js').ImportedSettings} ImportedSettings */
/** @typedef {import('./storage-adapter.js').StoreNotice} StoreNotice */
/** @typedef {Extract<import('./storage-adapter.js').RevisionedProject, {status: 'current'}>} CurrentProject */
/** @typedef {{ structure?: ProjectStructure, values: Map<string, object|null>, base?: CurrentProject, projection?: ProjectStructure, request?: CommitRequest, next?: Pending }} Pending */

/** @param {CurrentProject} snapshot @returns {ExpectedProjects} */
function expectation(snapshot) {
  return new Map([[snapshot.projectId, { incarnation: snapshot.incarnation, structureRevision: snapshot.structure.revision,
    instanceRevisions: new Map([...snapshot.instances].map(([id, state]) => [id, state.revision])) }]]);
}

/** @param {ProjectEntry} entry @returns {ProjectStructure} */
function initialStructure({ name, cycle, created, modified }) {
  return projectStructure({ projectMeta: { name, cycle, created, modified } });
}

/** @param {ProjectStructure} doc @returns {ProjectStructure} */
function structureOf(doc) { return cloneState(projectStructure(doc)); }

/**
 * Browser project storage. The registry, project lifecycle, membership, data
 * and receipts share the revisioned IndexedDB transaction. Browser metadata
 * holds the active project, view location and best-effort invalidations.
 */
export class RevisionedLocalAdapter extends StorageAdapter {
  supportsMultiProject = true;
  supportsRevisionedWrites = true;

  /**
   * @param {string} [prefix] browser metadata and record namespace
   * @param {{ open?: () => Promise<IDBDatabase>, current?: () => IDBDatabase|null,
   *   initialize?: (store: ReturnType<typeof createRevisionedStore>) => Promise<void> }} [options]
   */
  constructor(prefix = REVISIONED_PREFIX, { open = openRevisionedDB, current = currentRevisionedDB, initialize } = {}) {
    super();
    this._P = prefix;
    this._limit = ANSWER_LIMIT;
    this._store = createRevisionedStore(open, prefix, () => this._limit, current);
    this._initialize = initialize;
    /** @type {Promise<void>|null} */
    this._ready = null;
    /** @type {ProjectEntry[]} */
    this._entries = [];
    /** @type {ImportedSettings|null} */
    this._settingsImport = null;
    try {
      const entries = JSON.parse(readItem(`${prefix}projects`) ?? '[]');
      if (Array.isArray(entries)) this._entries = entries;
    } catch { /* hint only */ }
    /** @type {Map<string, ProjectEntry>} */
    this._creating = new Map();
    /** @type {string|null} */
    this._activeFallback = null;
    /** @type {Map<string, CurrentProject>} compatibility callers' last confirmed base */
    this._base = new Map();
    /** @type {Map<string, ProjectStructure>} the UI's normalized projection of a loaded structure */
    this._loaded = new Map();
    /** @type {Map<string, Pending>} */
    this._pending = new Map();
    /** @type {Map<string, Pending>} */
    this._writing = new Map();
    /** @type {Map<string, number>} */
    this._replacing = new Map();
    /** @type {Map<string, ProjectDoc>} */
    this._held = new Map();
    /** @type {Map<string, 'changed'|'deleted'>} */
    this._conflicts = new Map();
    /** @type {Set<string>} */
    this._failures = new Set();
    /** @type {Set<string>} */
    this._unreadable = new Set();
    /** @type {Set<() => void>} */
    this._statusListeners = new Set();
    /** @type {Set<() => void>} */
    this._registryListeners = new Set();
    /** @type {Array<[string, string]>} */
    this._browserWrites = [];
    this._lifecycle = Promise.resolve();
    this._flushing = Promise.resolve();
    void this.ready();
  }

  /** @private */
  _ensureReady() {
    if (!this._ready) {
      this._ready = Promise.resolve().then(() => this._initialize?.(this._store))
        .then(() => this._replayUnload())
        .then(() => this._refreshEntries()).then(() => { this._initialize = undefined; this._fail('open', false); })
        .catch(error => { this._ready = null; this._fail('open', true); throw error; });
    }
    return this._ready;
  }

  /** @override */
  async ready() { await this._ensureReady().catch(() => {}); }

  /** @override */
  getBrowserPrefix() { return this._P; }

  /** @override */
  async readyRevisionedRegistry() {
    await this._ensureReady();
    await this._lifecycle;
    await this._refreshEntries();
  }

  /** @private */
  async _refreshEntries() {
    const { entries, settingsImport } = await this._store.registry();
    const changed = !sameState(entries, this._entries);
    this._entries = entries;
    this._settingsImport = settingsImport;
    writeItem(`${this._P}projects`, JSON.stringify(this._entries));
    if (changed) for (const listener of this._registryListeners) listener();
  }

  /** @override */
  onRegistryChange(cb) { this._registryListeners.add(cb); }

  /** @override */
  readBrowserSettings() { return readRevisionedSettings(this._P, this._settingsImport).value; }

  /** @override */
  writeBrowserSettings(base, value) { return writeRevisionedSettings(this._P, this._settingsImport, base, value); }

  /** @override */
  listProjects() {
    const entries = new Map([...this._entries.map(entry => /** @type {[string, ProjectEntry]} */ ([entry.id, entry])), ...this._creating]);
    for (const [id, doc] of this._held) {
      if (!entries.has(id)) entries.set(id, { ...doc.projectMeta, id, status: this._base.get(id)?.writable === false ? 'completed' : 'active' });
    }
    return [...entries.values()];
  }

  /** @override */
  getActiveProjectId() { return this._activeFallback ?? readItem(`${this._P}activeProject`); }

  /** @override */
  setActiveProjectId(id) { this._activeFallback = writeItem(`${this._P}activeProject`, id) ? null : id; }

  /** @private @param {() => Promise<void>} action */
  _changeLifecycle(action) {
    const pending = this._lifecycle.then(() => this._ensureReady()).then(action);
    this._lifecycle = pending.catch(() => {});
    return pending;
  }

  /** @override */
  createProject(name, cycleId = DEFAULT_CYCLE) {
    const id = uid();
    const cycle = getCycle(cycleId).id;
    const now = new Date().toISOString();
    this.addProjectEntry({ id, name: name || 'Neues Projekt', cycle, created: now, modified: now, status: 'active' });
    this.setActiveProjectId(id);
    return id;
  }

  /** @override @param {ProjectEntry} entry */
  addProjectEntry(entry) {
    this._creating.set(entry.id, { ...entry });
    void this._changeLifecycle(() => this._createEntries()).catch(() => {});
  }

  /** @private */
  async _createEntries() {
    for (const [id, entry] of this._creating) {
      try {
        await this._store.create(entry, initialStructure(entry));
        const snapshot = await this._store.read(id);
        if (snapshot.status === 'current') {
          this._base.set(id, snapshot);
          const pending = this._pending.get(id);
          if (pending) pending.base ??= snapshot;
        }
        this._creating.delete(id);
        this._entries = [...this._entries.filter(known => known.id !== id), entry];
        this._fail(`create:${id}`, false);
        this._announce({ projectId: id, structureChanged: true });
      } catch (error) {
        this._fail(`create:${id}`, true);
        throw error;
      }
    }
    await this._refreshEntries();
  }

  /** @override */
  setProjectStatus(id, status) {
    // Capture pending edits before issuing the lifecycle change. A later
    // write sees the completed flag in the very transaction that checks it.
    const saved = this.flush();
    const base = this._base.get(id);
    const changing = this._changeLifecycle(async () => {
      await saved;
      if (this._pending.has(id) || this._writing.has(id)) throw new Error('Pending project edits');
      const current = base ?? await this._store.read(id);
      if (current.status === 'missing') throw new Error('Project missing');
      await this._store.status(id, current.incarnation, status);
      const loaded = this._base.get(id);
      if (loaded?.incarnation === current.incarnation) this._base.set(id, { ...loaded, writable: status !== 'completed' });
      this._fail(`status:${id}`, false);
      await this._registryChanged(id);
    });
    void changing.catch(() => this._fail(`status:${id}`, true));
    return changing;
  }

  /** @override */
  reorderProjects(from, to) {
    const list = this.listProjects();
    if (from === to || !list[from] || !list[to]) return;
    void this._changeLifecycle(async () => {
      await this._store.reorder(list[from].id, list[to].id, from < to);
      await this._registryChanged(list[from].id);
      this._fail('order', false);
    }).catch(() => this._fail('order', true));
  }

  /** @override Project names and timestamps follow the confirmed structure. */
  updateProjectEntry(_id, _patch) {}

  /** @override */
  async deleteProject(id) {
    const loaded = this._base.get(id);
    return this._changeLifecycle(async () => {
      try {
        const snapshot = loaded ?? await this._store.read(id);
        await this._store.remove(id, snapshot.status === 'current' ? expectation(snapshot) : undefined);
      } catch (error) {
        if (error?.code === 'otherTab') { this._conflicts.set(id, 'changed'); this._notifyStatus(); }
        throw error;
      }
      this._forget(id);
      const prefix = this._projectPrefix(id);
      for (const key of storageKeys()) if (key.startsWith(prefix)) {
        try { localStorage.removeItem(key); } catch { /* metadata is optional */ }
      }
      await this._registryChanged(id);
    });
  }

  /** @override @param {string} id @param {{ instanceIds?: string[] }} [options] */
  async readRevisionedProject(id, { instanceIds } = {}) {
    await this._lifecycle;
    await this._ensureReady();
    return this._store.read(id, instanceIds);
  }

  /** @override @param {CommitRequest} request
   * @param {import('./storage-adapter.js').BeforeCommit} [beforeCommit] @returns {Promise<CommitOutcome>}
   */
  async commitProject(request, beforeCommit) {
    try {
      await this._lifecycle;
      await this._ensureReady();
      const outcome = await this._store.commit(request, beforeCommit);
      this._afterCommit(request, outcome);
      return outcome;
    } catch { return { status: 'unconfirmed' }; }
  }

  /** @override */
  commitProjectSync(request, settled) {
    if (this._initialize || this._creating.has(request.projectId)) return false;
    // The transaction reads before it writes. A page that is going down no
    // longer answers that read, so the next start may have to repeat the write.
    const key = `${this._P}unload:${request.operationId}`;
    writeItem(key, JSON.stringify({ ...request, expectedInstances: [...request.expectedInstances ?? []] }));
    const started = this._store.commitSync(request, result => {
      if (result.status !== 'unconfirmed') removeItem(key);
      this._afterCommit(request, result);
      settled(result);
    });
    if (!started) removeItem(key);
    return started;
  }

  /**
   * Repeat writes a closing page has submitted without seeing their outcome.
   * Their receipts keep a stored one from counting twice, and their expected
   * revisions keep an overtaken one from replacing newer data.
   * @private
   */
  async _replayUnload() {
    const prefix = `${this._P}unload:`;
    for (const key of storageKeys().filter(name => name.startsWith(prefix))) {
      /** @type {CommitRequest} */
      let request;
      try {
        const saved = JSON.parse(readItem(key));
        request = { ...saved, expectedInstances: new Map(saved.expectedInstances) };
      } catch { removeItem(key); continue; }
      try {
        const outcome = await this._store.commit(request);
        if (outcome.status !== 'unconfirmed') removeItem(key);
      } catch { /* The entry stays for the next start. */ }
    }
  }

  /** @override */
  async readCommitOutcome(id, incarnation, operationId) {
    await this._ensureReady();
    return this._store.receipt(id, incarnation, operationId);
  }

  /** @private @param {CommitRequest} request @param {CommitOutcome} outcome */
  _afterCommit(request, outcome) {
    if (outcome.status !== 'committed') return;
    if (request.structure) void this._refreshEntries().catch(() => {});
    this._announce({ projectId: request.projectId, instanceIds: request.instances.map(change => change.instanceId),
      structureChanged: Boolean(request.structure) });
  }

  /** @private @param {string} id */
  async _registryChanged(id) {
    this._announce({ projectId: id, structureChanged: true });
    await this._refreshEntries().catch(() => {});
  }

  /** @private @param {StoreNotice} notice */
  _announce(notice) {
    writeItem(`${this._P}change`, JSON.stringify({ ...notice, delivery: uid() }));
  }

  /** @override @param {(notice?: StoreNotice) => void} receive */
  subscribe(receive) {
    if (typeof window === 'undefined') return () => {};
    const listener = event => {
      if (event.key === null) { receive(); return; }
      if (event.key !== `${this._P}change`) return;
      let notice;
      try { notice = JSON.parse(event.newValue); } catch { return; }
      if (!notice || typeof notice.projectId !== 'string') return;
      if (notice.structureChanged) void this._refreshEntries().then(() => receive(notice), () => receive(notice));
      else receive(notice);
    };
    window.addEventListener('storage', listener);
    return () => window.removeEventListener('storage', listener);
  }

  /** @override */
  async loadProjectDoc(id) {
    const held = this._held.get(id);
    if (held) return cloneState(held);
    try {
      const snapshot = await this.readRevisionedProject(id);
      this._unreadable.delete(id);
      this._fail(`read:${id}`, false);
      if (snapshot.status === 'missing') return null;
      this._base.set(id, snapshot);
      this._loaded.delete(id);
      this._conflicts.delete(id);
      this._notifyStatus();
      return revisionedProjectDoc(snapshot);
    } catch (error) {
      this._unreadable.add(id);
      this._fail(`read:${id}`, true);
      throw error;
    }
  }

  /** @override */
  markLoaded(id, doc) { this._loaded.set(id, structureOf(doc)); }

  /**
   * Bind an authoritative snapshot the revisioned facade has adopted. A
   * compatibility draft keeps the snapshot it already captured.
   * @override
   * @param {CurrentProject} snapshot
   */
  bindRevisionedProject(snapshot) { this._base.set(snapshot.projectId, snapshot); }

  /** @override */
  saveProjectMeta(id, doc) {
    if (id == null) return;
    const structure = structureOf(doc);
    const base = this._base.get(id);
    if (!this._pending.has(id) && !this._writing.has(id)
        && sameState(this._loaded.get(id) ?? base?.structure.value, structure)) return;
    this._draft(id).structure = structure;
  }

  /** @override */
  putModule(id, instanceId, value) { if (id != null) this._draft(id).values.set(instanceId, cloneState(value)); }

  /** @override */
  removeModule(id, instanceId) { if (id != null) this._draft(id).values.set(instanceId, null); }

  /** @private @param {string} id @returns {Pending} */
  _draft(id) {
    let pending = this._pending.get(id);
    const base = this._base.get(id);
    const projection = this._loaded.get(id);
    if (!pending) {
      pending = { values: new Map(), base, projection };
      this._pending.set(id, pending);
      return pending;
    }
    if (pending.request || pending.next || this._replacing.has(id)) {
      return pending.next ??= { values: new Map(), base, projection };
    }
    return pending;
  }

  /** @private @param {string} id @param {Pending} pending @returns {CommitRequest|null} */
  _request(id, pending) {
    const base = pending.base;
    if (!base) return null;
    const projection = pending.projection ?? base.structure.value;
    const structure = pending.structure && !sameState(projection, pending.structure)
      ? { expectedRevision: base.structure.revision, value: pending.structure } : undefined;
    const membership = structure && instanceModuleIds(structure.value.phases);
    const instances = [...pending.values].filter(([instanceId, value]) => {
      // A structure change already removes this instance, including its value.
      if (membership && !membership.has(instanceId) && value === null) return false;
      const confirmed = base.instances.get(instanceId);
      return !confirmed || !sameState(confirmed.value, value);
    }).map(([instanceId, value]) => ({ instanceId, value, expectedRevision: base.instances.get(instanceId)?.revision ?? null }));
    return { projectId: id, incarnation: base.incarnation, operationId: uid(), structure, instances };
  }

  /** @private @param {string} id @param {Pending} pending @param {CommitOutcome} result */
  _finishBatch(id, pending, result) {
    this._writing.delete(id);
    if (this._pending.get(id) !== pending) return;
    if (result.status !== 'committed') {
      const failed = result.status === 'unconfirmed' || result.status === 'conflict' && result.aborted;
      this._fail(`write:${id}`, Boolean(failed));
      if (!failed) this._conflicts.set(id, result.status === 'missing' ? 'deleted' : 'changed');
      this._notifyStatus();
      return;
    }
    const confirmed = this._confirm(pending.request, result, pending.base);
    if (pending.next) {
      if (pending.next.base === pending.base) {
        pending.next.base = confirmed;
        pending.next.projection = pending.request.structure?.value ?? pending.next.projection;
      }
      this._pending.set(id, pending.next);
    } else this._pending.delete(id);
    if (!this._pending.has(id)) this._held.delete(id);
    this._conflicts.delete(id);
    this._fail(`write:${id}`, false);
    this._notifyStatus();
  }

  /** @private @param {CommitRequest} request @param {CommittedProject} result @param {CurrentProject} base */
  _confirm(request, result, base) {
    const structure = request.structure?.value ?? base.structure.value;
    const revisions = new Map(base.instances);
    if (request.structure) {
      const membership = instanceModuleIds(structure.phases);
      for (const id of revisions.keys()) if (!membership.has(id)) revisions.delete(id);
    }
    const changes = new Map(request.instances.map(change => [change.instanceId, change]));
    for (const [id, revision] of result.instanceRevisions) {
      const change = changes.get(id);
      revisions.set(id, { revision, value: change ? committedInstanceValue(change.value, change.view?.keys ?? [], result, id) : null });
    }
    /** @type {CurrentProject} */
    const confirmed = { ...base, instances: revisions, structure: {
      revision: request.structure ? result.structureRevision : base.structure.revision, value: structure,
    } };
    if (this._base.get(request.projectId) === base) {
      this._base.set(request.projectId, confirmed);
      if (request.structure) this._loaded.set(request.projectId, structure);
    }
    return confirmed;
  }

  /** @private @param {string} id @param {Pending} pending */
  _beginBatch(id, pending) {
    if (this._writing.has(id) || this._replacing.has(id) || this._conflicts.has(id)) return null;
    pending.request ??= this._request(id, pending);
    if (!pending.request) { this._fail(`write:${id}`, true); return null; }
    if (!pending.request.structure && !pending.request.instances.length) {
      if (pending.next) this._pending.set(id, pending.next);
      else { this._pending.delete(id); this._held.delete(id); }
      this._fail(`write:${id}`, false);
      return null;
    }
    this._writing.set(id, pending);
    return pending.request;
  }

  /** @override */
  async flush() {
    const lifecycle = this._lifecycle;
    // Only one async drain at a time. A later flush also waits for the
    // transaction a previous async or unload drain has already started.
    const drained = this._flushing.then(async () => {
      await lifecycle;
      try {
        await this._ensureReady();
        if (this._creating.size) await this._createEntries();
      } catch { return; }
      for (const [id, pending] of this._pending) {
        const retry = !!pending.request;
        const request = this._beginBatch(id, pending);
        if (!request) continue;
        /** @type {CommitOutcome|null} */
        let result = null;
        if (retry) {
          try { result = await this._store.receipt(id, request.incarnation, request.operationId); }
          catch { result = { status: 'unconfirmed' }; }
        }
        if (!result) result = await this._store.commit(request);
        this._afterCommit(request, result);
        this._finishBatch(id, pending, result);
      }
    });
    this._flushing = drained.catch(() => {});
    await drained;
  }

  /** @override */
  flushSync() {
    for (const [id, pending] of this._pending) {
      const request = this._beginBatch(id, pending);
      if (!request) continue;
      let complete;
      const submitted = new Promise(resolve => { complete = resolve; });
      if (this.commitProjectSync(request, result => { this._finishBatch(id, pending, result); complete(); })) {
        this._flushing = Promise.all([this._flushing, submitted]).then(() => {});
      } else {
        this._writing.delete(id);
        this._fail(`write:${id}`, true);
      }
    }
  }

  /** @override */
  dropPending(id) {
    this._pending.delete(id);
    this._fail(`write:${id}`, false);
  }

  /** @override */
  hasEdits(id, doc) {
    return this._pending.has(id) || this._writing.has(id) || (this._base.has(id)
      && !sameState(this._loaded.get(id) ?? this._base.get(id).structure.value, structureOf(doc)));
  }

  /** @override */
  leaveProject(id, doc) { if (this.hasEdits(id, doc)) this._held.set(id, cloneState(doc)); }

  /** @override */
  hasHeldEdits() { return this._held.size > 0; }

  /** @override */
  isPartlyLoaded(id) { return this._unreadable.has(id); }

  /** @override */
  getStatus(id) { return { failing: this._failures.size > 0, conflict: this._conflicts.get(id) ?? null }; }

  /** @override */
  onStatusChange(cb) { this._statusListeners.add(cb); return () => { this._statusListeners.delete(cb); }; }

  /** @private */
  _notifyStatus() { for (const listener of this._statusListeners) listener(); }

  /** @private @param {string} key @param {boolean} failed */
  _fail(key, failed) {
    if (this._failures.has(key) === failed) return;
    if (failed) this._failures.add(key); else this._failures.delete(key);
    this._notifyStatus();
  }

  /** @override */
  async retry() { await this.flush(); this._writeBrowserMetadata(); }

  /** @private */
  _writeBrowserMetadata() {
    try { writeAll(this._browserWrites); this._browserWrites = []; } catch { /* keep metadata for retry */ }
    this._fail('metadata', this._browserWrites.length > 0);
  }

  /** @override @param {ProjectReplacement[]} items @param {Array<[string, string]>} [extra] @param {ReplaceOptions} [options] */
  async replaceProjects(items, extra = [], { expectedProjects, beforeReplace, importedSettings } = {}) {
    // Freeze the set of old drafts now. A generation entered during the
    // replacement must keep its old base and encounter the incarnation check.
    const pendingBefore = new Map(items.map(item => [item.id, this._pending.get(item.id)]));
    for (const { id } of items) this._replacing.set(id, (this._replacing.get(id) ?? 0) + 1);
    try {
      await this._changeLifecycle(async () => {
        const settingsImport = await this._store.replace(items, expectedProjects, {
          beforeReplace,
          settings: importedSettings && { value: importedSettings, readBrowser: () => readBrowserSettings(this._P) },
        });
        if (settingsImport) this._settingsImport = settingsImport;
        // Generic caller metadata may mirror a committed change. Imported
        // settings are authoritative in IndexedDB and never written here.
        this._browserWrites.push(...extra);
        this._writeBrowserMetadata();
        for (const { id } of items) {
          const previous = pendingBefore.get(id);
          const pending = this._pending.get(id);
          if (!pending || pending === previous && !previous.next) this._forget(id);
          else if (pending === previous) this._pending.set(id, previous.next);
          this._announce({ projectId: id, structureChanged: true });
        }
        await this._refreshEntries().catch(() => {});
      });
    } finally {
      for (const { id } of items) {
        const remaining = this._replacing.get(id) - 1;
        if (remaining) this._replacing.set(id, remaining); else this._replacing.delete(id);
      }
    }
  }

  /** @override */
  async importProjectDoc(id, doc) { await this.replaceProjects([{ id, doc }]); }

  /**
   * @override
   * @param {string[]} ids
   * @param {{ id: string, doc: ProjectDoc }} [open]
   * @returns {Promise<Array<ProjectDoc & { id: string, incomplete?: boolean }>>}
   */
  async exportProjectDocs(ids, open) {
    const docs = [];
    for (const id of ids) {
      const local = this._held.get(id) ?? (open?.id === id && this.hasEdits(id, open.doc) ? open.doc : null);
      try {
        const snapshot = await this.readRevisionedProject(id);
        if (snapshot.status === 'current') docs.push({ id, ...revisionedProjectDoc(snapshot) });
        if (local) docs.push({ id, ...local });
      } catch {
        const entry = this.listProjects().find(project => project.id === id);
        if (local) docs.push({ id, ...local, incomplete: true });
        else if (entry) docs.push({ id, ...initialStructure(entry), moduleStates: {}, incomplete: true });
      }
    }
    return docs;
  }

  /** @override */
  readLocalProjectBinding(id) {
    if (this._unreadable.has(id) || this._conflicts.has(id)) return null;
    return this._base.get(id)?.incarnation ?? null;
  }

  /** @override */
  async checkStoredModuleState(id, instanceId, expected, stillCurrent) {
    const base = this._base.get(id);
    if (!base || !stillCurrent()) return 'unavailable';
    try {
      const snapshot = await this.readRevisionedProject(id, { instanceIds: [instanceId] });
      if (!stillCurrent() || this._base.get(id) !== base) return 'unavailable';
      if (snapshot.status === 'missing' || snapshot.incarnation !== base.incarnation) return 'stale';
      const stored = snapshot.instances.get(instanceId)?.value ?? null;
      if (sameState(stored, expected)) return 'current';
      if (this._pending.has(id) && sameState(stored, base.instances.get(instanceId)?.value ?? null)) return 'pending';
      return 'stale';
    } catch { return 'unavailable'; }
  }

  /** @private @param {string} id */
  _projectPrefix(id) { return `${this._P}p_${id}_`; }

  /** @override */
  localProjectMetadataKey(id, name) { return projectMetadataKey(this._projectPrefix(id), name); }

  /** @override */
  readLastRoute(id) { return readProjectRoute(this._projectPrefix(id)); }

  /** @override */
  writeLastRoute(id, route) { writeProjectRoute(this._projectPrefix(id), route); }

  /** @private @param {string} id */
  _forget(id) {
    this._base.delete(id);
    this._loaded.delete(id);
    this._held.delete(id);
    this._conflicts.delete(id);
    this._unreadable.delete(id);
    this.dropPending(id);
    this._fail(`read:${id}`, false);
    this._notifyStatus();
  }
}
