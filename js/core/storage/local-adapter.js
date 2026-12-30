import { uid } from '../uid.js';
import { StorageAdapter } from './storage-adapter.js';
import { VERSION } from '../version.js';
import { stripPatch } from '../version-utils.js';
import { DEFAULT_CYCLE, getCycle } from '../cycles/cycles.js';
import { cloneState, sameState } from '../plain-state.js';
import { ANSWER_LIMIT, openDB, idbGet, idbGetAllForProject, idbBatch, idbBatchSync, idbDeleteAllForProject, idbReplaceProjects } from '../idb-store.js';
import { projectMetadataKey, readItem, readProjectRoute, storageKeys, writeAll, writeItem, writeProjectRoute } from './local-store.js';
import { createRevisionedStore } from './revisioned-idb.js';

const genId = () => uid();

/** The IndexedDB functions the adapter works with; tests pass their own. */
const IDB = { openDB, idbGet, idbGetAllForProject, idbBatch, idbBatchSync, idbDeleteAllForProject, idbReplaceProjects };

/** Longest wait for an answer, in ms, after IndexedDB did not answer a read. */
const SHORT_LIMIT = 3000;

/** Marks a deleted instance in `_unstored`. */
const DELETED = Symbol('deleted');

/** Stands for a stored state this tab does not know: a write is on its way. Equals no state. */
const UNKNOWN = Symbol('unknown');

/**
 * What a state is compared with later. An own copy: the state itself is the
 * cached one that `getModuleState` hands out. If a reader wrote into it, the
 * change would show in both and never be announced to other tabs, which would
 * then overwrite it without asking.
 * @param {any} state
 * @returns {any}
 */
const known = (state) => {
  try { return cloneState(state); } catch { return UNKNOWN; }
};

/** @param {any} base what `known` returned, or undefined: nothing stored @param {any} state or undefined @returns {boolean} */
const isKnown = (base, state) => {
  if (base === undefined || state === undefined) return base === state;
  return base !== UNKNOWN && sameState(base, state);
};

/**
 * Projektschlüssel der Altform (`<projekt>models`, `<projekt>optimizations`).
 * Gelesen nur als Eingabe der Übernahme in die Besitzer-Instanzen
 * (`core/project-models.js`), nie mehr geschrieben.
 */
const LEGACY_MODEL_KEYS = /** @type {const} */ (['models', 'optimizations']);

/**
 * Web storage: localStorage for the project registry and the top-level state,
 * IndexedDB for module states.
 *
 * Two things can keep a project from being written, and neither loses data in
 * memory:
 * - **Storage fails** (`failing`): full or unavailable. Queues are kept and
 *   written by the next attempt.
 * - **Another tab saved the project** (`conflict`). Every change of a project
 *   writes a new revision (`p_<id>_rev`); a tab whose own revision is older
 *   writes nothing more until the user decided.
 */
export class LocalAdapter extends StorageAdapter {
  supportsMultiProject = true;
  supportsRevisionedWrites = true;

  /** @override The legacy write-behind queue has its own persistent store. */
  get usesRevisionedProjectStore() { return false; }

  /**
   * @param {string} [prefix] localStorage version namespace
   * @param {Partial<typeof IDB>} [idb] replaces IndexedDB functions in tests
   */
  constructor(prefix = `dmike_v${stripPatch(VERSION)}_`, idb = {}) {
    super();
    this._P = prefix;
    this._idb = { ...IDB, ...idb };
    /**
     * What this tab last read or stored, for the open project and the held
     * ones. `modules`: own copies of the states (see `known`). `entry`: registry entry.
     * @type {Map<string, { entry: any, rev: string|null, meta: string|null, modules: Map<string, any> }>}
     */
    this._base = new Map();
    /** @type {Set<string>} projects another tab changed or deleted */
    this._conflicts = new Set();
    /** @type {Map<string, boolean>} projects whose module states could not be read → whether they can be by now */
    this._unreadable = new Map();
    this._limit = ANSWER_LIMIT;
    this._revisioned = createRevisionedStore(this._idb.openDB, prefix, () => this._limit);
    this._stalled = false; // the last read failed
    /** @type {Set<string>} projects being replaced right now */
    this._replacing = new Set();
    /** @type {Set<string>} projects deleted by this tab; late writes are dropped */
    this._deleted = new Set();
    /** @type {Map<string, object>} unsaved versions of projects the user left */
    this._held = new Map();
    /** @type {Map<string, Map<string, any>>} newest state per instance until it is committed */
    this._unstored = new Map();
    /** @type {Map<string, (list: any[]) => any[]>} registry changes not yet stored */
    this._registryChanges = new Map();
    /** @type {string|null} active project while it cannot be stored */
    this._activeFallback = null;
    /** @type {Set<string>} what could not be written */
    this._failures = new Set();
    /** @type {Set<() => void>} */
    this._statusListeners = new Set();
    /** @type {Map<string, Map<string, object>>} pending per-project module writes */
    this._pending = new Map();
    /** @type {Map<string, Set<string>>} pending per-project deletes */
    this._pendingDel = new Map();
    /** @type {Promise<void>} commit of every IDB batch issued so far */
    this._inflight = Promise.resolve();
    this.migrateLegacyIfNeeded();
    // Warm the IDB connection now. flushSync() is the only write path that
    // survives an immediate reload, and it needs an ALREADY OPEN connection —
    // idbBatchSync bails with `if (!_db) return false` otherwise. Without
    // this, the first item of a fresh project can be entered and the page
    // reloaded before anything ever opened the database; the write then falls
    // back to the async path, which the browser may discard while tearing the
    // page down. That is Bug 012, and it stayed reproducible in roughly one
    // of twelve instant reloads until the connection was warmed here.
    // Kept, not discarded: boot awaits ready() so the connection is up before
    // the first edit can happen. Fire-and-forget left a race — a fresh project
    // reads nothing at boot, so load() returned before the open completed and
    // an item entered right away could still meet a closed database.
    this._warm = this._idb.openDB().catch(() => { /* a real read/write surfaces it */ });
    if (typeof window !== 'undefined') {
      window.addEventListener('storage', (e) => this.onStorageEvent(e.key));
    }
  }

  /**
   * Resolve once the IDB connection is open (or its open has failed), so that
   * flushSync() has a connection to write through. See the constructor. A
   * database that does not open must not keep the app from starting.
   * @returns {Promise<void>}
   */
  async ready() {
    let timer;
    const late = new Promise((resolve) => {
      timer = setTimeout(() => { this._stalled = true; resolve(undefined); }, this._limit);
    });
    await Promise.race([this._warm, late]);
    clearTimeout(timer);
  }

  _pp(id) { return `${this._P}p_${id}_`; }

  /**
   * The registry, plus projects another tab deleted while this one still has
   * them open or holds edits of them.
   */
  listProjects() {
    const list = this._registry();
    const ids = new Set(list.map((p) => p.id));
    for (const [id, { entry }] of this._base) if (!ids.has(id)) list.push(entry);
    return list;
  }

  /** @private */
  _registry() {
    let list;
    try { list = JSON.parse(readItem(`${this._P}projects`) || '[]'); }
    catch { list = []; }
    for (const change of this._registryChanges.values()) list = change(list);
    return list;
  }

  /**
   * Change the project registry. A change that cannot be stored stays in
   * memory and is applied to whatever the registry holds later, so projects
   * of other tabs survive it.
   * @param {string} key a later change with the same key replaces this one
   * @param {(list: any[]) => any[]} change
   * @private
   */
  _changeRegistry(key, change) {
    this._registryChanges.delete(key);
    this._registryChanges.set(key, change);
    this._storeRegistry();
  }

  /** @private */
  _storeRegistry() {
    const key = `${this._P}projects`;
    const text = JSON.stringify(this._registry());
    // Every save comes through here. Writing an unchanged list would only risk
    // replacing one another tab has just written (see _wasDropped).
    const stored = readItem(key) === text || writeItem(key, text);
    if (stored) this._registryChanges.clear();
    this._setFailure('registry', !stored);
  }

  getActiveProjectId() { return this._activeFallback ?? readItem(`${this._P}activeProject`); }
  setActiveProjectId(id) {
    this._activeFallback = writeItem(`${this._P}activeProject`, id) ? null : id;
  }

  /**
   * No live merge between tabs (see the revision check above). Returns a no-op
   * unsubscribe.
   * @param {() => void} _onRemoteChange
   * @returns {() => void}
   */
  subscribe(_onRemoteChange) { return () => {}; }

  // ─── Status: storage failing, other tabs ────────────────────

  /** @override */
  getStatus(id) {
    /** @type {null|'changed'|'deleted'} */
    let conflict = null;
    if (this._isOutdated(id)) conflict = this._registry().some((p) => p.id === id) ? 'changed' : 'deleted';
    return { failing: this._failures.size > 0, conflict, restorable: this._unreadable.get(id) === true };
  }

  /** @override */
  onStatusChange(cb) {
    this._statusListeners.add(cb);
    return () => { this._statusListeners.delete(cb); };
  }

  /** @private */
  _notifyStatus() { for (const cb of [...this._statusListeners]) cb(); }

  /** @private */
  _setFailure(what, failed) {
    if (failed === this._failures.has(what)) return;
    if (failed) this._failures.add(what); else this._failures.delete(what);
    this._notifyStatus();
  }

  /**
   * Another tab changed the storage.
   * @param {string|null} key null: everything was cleared
   */
  onStorageEvent(key) {
    if (key !== null && key !== `${this._P}projects` && !key.endsWith('_rev')) return;
    for (const id of this._base.keys()) this._isOutdated(id);
    if (this._conflicts.size) this._notifyStatus(); // changed ↔ deleted
  }

  /**
   * Whether another tab changed or deleted the project since this tab read or
   * wrote it. Projects this tab never opened are never outdated.
   * @param {string} id
   * @returns {boolean}
   * @private
   */
  _isOutdated(id) {
    if (this._conflicts.has(id)) return true;
    const base = this._base.get(id);
    if (!base) return false;
    let rev;
    try { rev = localStorage.getItem(this._revKey(id)); } catch { return false; }
    if (rev === base.rev) {
      if (this._registry().some((p) => p.id === id)) return false;
      if (this._wasDropped(id, base)) return false;
    }
    this._conflicts.add(id);
    this._notifyStatus();
    return true;
  }

  /**
   * The project is missing in the registry. Browser tabs are separate
   * processes: one that has not yet seen the newest list and stores its own
   * drops the projects added since. Deleting removes the revision first, so a
   * project that still has its revision was dropped, and is listed again.
   * @returns {boolean} whether it was dropped (true) or deleted (false)
   * @private
   */
  _wasDropped(id, base) {
    if (base.rev === null || !base.entry) return false;
    this.addProjectEntry(base.entry);
    return true;
  }

  _revKey(id) { return `${this._pp(id)}rev`; }

  /** @private */
  _localBindingKey(id) { return `${this._pp(id)}localBinding`; }

  /** @override */
  localProjectMetadataKey(id, name) { return projectMetadataKey(this._pp(id), name); }

  /** @private */
  _bindingForRevision(id, revision) {
    try {
      const record = JSON.parse(readItem(this._localBindingKey(id)) ?? 'null');
      return record?.revision === revision && typeof record.binding === 'string' ? record.binding : null;
    } catch { return null; }
  }

  /**
   * Record that this adapter produced the revision, preserving the local
   * identity only for ordinary writes. Older compatible builds can still edit
   * the project, but their unpaired revision must not revive its authority.
   * @private
   * @returns {Array<[string, string]>}
   */
  _revisionEntries(id, revision, renewLocalBinding = false) {
    const previous = renewLocalBinding ? null : this._bindingForRevision(id, readItem(this._revKey(id)));
    return [
      [this._localBindingKey(id), JSON.stringify({ binding: previous ?? uid(), revision })],
      [this._revKey(id), revision],
    ];
  }

  /** @override */
  readLocalProjectBinding(id) {
    const base = this._base.get(id);
    if (!base || this._replacing.has(id) || this._unreadable.has(id) || this._isOutdated(id)) return null;
    return this._bindingForRevision(id, base.rev);
  }

  /** @override */
  async checkStoredModuleState(id, instanceId, expected, stillCurrent) {
    const base = this._base.get(id);
    if (!base || !stillCurrent()) return 'unavailable';
    const binding = this.readLocalProjectBinding(id);
    if (!binding) return 'unavailable';
    const revision = base.rev;
    try {
      const stored = await this._idb.idbGet(id, instanceId, this._stalled ? SHORT_LIMIT : this._limit);
      if (!stillCurrent() || this._base.get(id) !== base || base.rev !== revision || this.readLocalProjectBinding(id) !== binding) return 'unavailable';
      if (JSON.stringify(stored ?? null) === JSON.stringify(expected)) return 'current';
      const previous = base.modules.get(instanceId);
      // In flight, the base state is unknown. A queued local edit can also
      // legitimately differ from the last committed version. A queued rewrite
      // of the very snapshot we loaded is not a local edit.
      if (this._unstored.get(id)?.has(instanceId)
          && (previous === UNKNOWN || (isKnown(previous, stored) && !isKnown(previous, expected ?? undefined)))) return 'pending';
      // A revision is announced before its IDB transaction starts. A tab may
      // have loaded that revision with the preceding module value. Use the
      // existing conflict guard so ordinary flush/reload cannot replace it.
      this._conflicts.add(id);
      this._notifyStatus();
      return 'stale';
    } catch { return 'unavailable'; }
  }

  /** @override */
  readLastRoute(id) { return readProjectRoute(this._pp(id)); }

  /** @override */
  writeLastRoute(id, route) { writeProjectRoute(this._pp(id), route); }

  /** Tell other tabs that the project changed. @private */
  _bumpRevision(id) {
    const rev = uid();
    const base = this._base.get(id);
    try {
      writeAll(this._revisionEntries(id, rev));
      if (base) base.rev = rev;
    } catch { /* revision notification is best effort, as before */ }
  }

  /** @override */
  markLoaded(id, doc) {
    const base = this._base.get(id);
    if (base && base.meta === null) base.meta = this._metaText(doc);
  }

  /** Whether memory, not the storage, has the version of this tab. @private */
  _isUnsaved(id) {
    return this._conflicts.has(id) || this._failures.has(`meta:${id}`) || Boolean(this._unstored.get(id)?.size);
  }

  /** @override */
  hasEdits(id, doc) {
    const base = this._base.get(id);
    if (!base) return this._isUnsaved(id);
    if (base.meta !== this._metaText(doc)) return true;
    return [...this._unstored.get(id) ?? []].some(([k, state]) => (
      state === DELETED ? base.modules.has(k) : !isKnown(base.modules.get(k), state)));
  }

  /** @override */
  leaveProject(id, doc) {
    if (this._base.has(id)) this.saveProjectMeta(id, doc); // edited since the last save
    if (this.hasEdits(id, doc)) { this._held.set(id, doc); return; }
    // Nothing to lose: forget it, so that queued rewrites of unchanged modules
    // cannot replace what another tab stores from now on.
    this._forget(id);
  }

  /** @override */
  hasHeldEdits() { return this._held.size > 0; }

  /** @override */
  isPartlyLoaded(id) { return this._unreadable.has(id); }

  /** A held project that is stored by now needs no copy in memory. @private */
  _releaseHeld(id) {
    if (this._held.has(id) && !this._isUnsaved(id)) this._forget(id);
  }

  /** @private */
  _forget(id) {
    this._base.delete(id);
    this._held.delete(id);
    this._conflicts.delete(id);
    this._unreadable.delete(id);
    this.dropPending(id);
    this._setFailure(`meta:${id}`, false);
  }

  /** @override */
  async retry() {
    if (this._registryChanges.size) this._storeRegistry();
    for (const [id, doc] of this._held) this.saveProjectMeta(id, doc);
    for (const id of [...this._unreadable.keys()]) {
      if (await this._isReadable(id)) this._setFailure(`modules:${id}`, Boolean(this._unstored.get(id)?.size));
    }
    await this.flush();
    for (const id of [...this._held.keys()]) this._releaseHeld(id);
  }

  // ─── Projects ───────────────────────────────────────────────

  /** @override @param {string} id @param {{ instanceIds?: string[] }} [options] */
  async readRevisionedProject(id, { instanceIds } = {}) {
    const snapshot = await this._revisioned.read(id, instanceIds);
    if (snapshot.status === 'current') return snapshot;

    // The existing write-behind callers still use the legacy storage path.
    // Seed their durable snapshot only when entering the revisioned path.
    const entry = this._registry().find(project => project.id === id);
    if (!entry) return snapshot;
    const legacy = await this._readDoc(id, () => { throw new Error('Cannot seed an incomplete project'); });
    if (!legacy) return snapshot;
    const { moduleStates, ...structure } = legacy;
    await this._revisioned.seed(id, structure, moduleStates, entry.status !== 'completed');
    return this._revisioned.read(id, instanceIds);
  }

  /** @override */
  commitProject(request, beforeCommit) { return this._revisioned.commit(request, beforeCommit); }

  /** @override */
  readCommitOutcome(id, incarnation, operationId) {
    return this._revisioned.receipt(id, incarnation, operationId);
  }

  createProject(name, cycleId = DEFAULT_CYCLE) {
    const id = genId();
    const cycle = getCycle(cycleId).id;
    const now = new Date().toISOString();
    this.addProjectEntry({ id, name: name || 'Neues Projekt', cycle, created: now, modified: now, status: 'active' });
    this._bumpRevision(id); // tells it from a deleted project before its first edit
    this.setActiveProjectId(id);
    return id;
  }

  setProjectStatus(id, status) {
    const outdated = this._isOutdated(id);
    this._patchBaseEntry(id, { status });
    // Open: written with this tab's version, if the user keeps it.
    if (outdated && !this._held.has(id)) return;
    this._changeRegistry(`status:${id}`, (list) => list.map((p) => (p.id === id ? { ...p, status } : p)));
    this._bumpRevision(id);
  }

  reorderProjects(from, to) {
    const { length } = this.listProjects();
    if (from < 0 || from >= length || to < 0 || to >= length) return;
    this._changeRegistry(`order:${uid()}`, (list) => {
      const next = [...list];
      next.splice(to, 0, ...next.splice(from, 1));
      return next;
    });
  }

  /** @private */
  _patchBaseEntry(id, patch) {
    const base = this._base.get(id);
    if (base) base.entry = { ...base.entry, ...patch };
  }

  async loadProjectDoc(id) {
    const entry = this._registry().find((p) => p.id === id);
    if (entry) this._deleted.delete(id); // another tab kept it
    const held = this._held.get(id);
    if (held) { this._held.delete(id); return held; }
    const rev = readItem(this._revKey(id));
    this._unreadable.delete(id);
    const doc = await this._readDoc(id, () => this._unreadable.set(id, false));
    // Modules that could not be read start empty: writing them would replace
    // the stored states.
    this._setFailure(`modules:${id}`, this._unreadable.has(id));
    if (doc) {
      // Seed an identity on first load, or after a compatible older writer
      // changed the revision without updating the browser-only binding.
      if (!this._unreadable.has(id) && readItem(this._revKey(id)) === rev && !this._bindingForRevision(id, rev)) {
        writeItem(this._localBindingKey(id), JSON.stringify({ binding: uid(), revision: rev }));
      }
      this._base.set(id, {
        entry, rev, meta: null,
        modules: new Map(Object.entries(doc.moduleStates).map(([k, state]) => [k, known(state)])),
      });
      if (this._conflicts.delete(id)) this._notifyStatus();
    }
    return doc;
  }

  /**
   * Once IndexedDB did not answer, every further read gets less time, so that
   * the waits of several projects do not add up.
   * @private
   */
  async _readStates(id) {
    try {
      const states = await this._idb.idbGetAllForProject(id, this._stalled ? SHORT_LIMIT : undefined);
      this._stalled = false;
      return states;
    } catch (err) { this._stalled = true; throw err; }
  }

  /** @private */
  async _readDoc(id, onUnreadable = () => {}) {
    if (!this._registry().some(p => p.id === id)) return null;
    const p = this._pp(id);
    const j = (k) => { const v = readItem(`${p}${k}`); return v ? JSON.parse(v) : null; };
    const moduleStates = {};
    try {
      for (const [instanceId, state] of await this._readStates(id)) moduleStates[instanceId] = state;
    } catch (err) {
      console.error('[LocalAdapter] IDB read failed', id, err);
      onUnreadable();
    }
    /** @type {import('./storage-adapter.js').LoadedProjectDoc} */
    const doc = {
      projectMeta: j('projectMeta') || {},
      phases: j('phases') || {},
      phaseAchievement: j('phaseAchievement') || {},
      phaseAchievementHistory: j('phaseAchievementHistory') || {},
      chartEdits: j('chartEdits') || {},
      dashboard: j('dashboard'),
      version: readItem(`${p}version`) || VERSION,
      moduleStates,
    };
    // Altschlüssel nur als Eingabe der Übernahme in die Besitzer (Regel D5),
    // solange sie noch im Speicher stehen; saveProjectMeta löscht sie.
    for (const k of LEGACY_MODEL_KEYS) {
      if (readItem(`${p}${k}`) != null) doc[k] = j(k) || {};
    }
    return doc;
  }

  /** @private */
  _metaEntries(id, doc) {
    const p = this._pp(id);
    /** @type {Array<[string, string|null]>} */
    const entries = [
      [`${p}projectMeta`, JSON.stringify(doc.projectMeta || {})],
      [`${p}phases`, JSON.stringify(doc.phases || {})],
      [`${p}phaseAchievement`, JSON.stringify(doc.phaseAchievement || {})],
      [`${p}phaseAchievementHistory`, JSON.stringify(doc.phaseAchievementHistory || {})],
      [`${p}chartEdits`, JSON.stringify(doc.chartEdits || {})],
      [`${p}dashboard`, JSON.stringify(doc.dashboard ?? null)],
      [`${p}version`, doc.version || VERSION],
    ];
    return entries;
  }

  /** @private */
  _metaText(doc) { return JSON.stringify(this._metaEntries('', doc)); }

  /** @private */
  _legacyEntries(id) {
    return LEGACY_MODEL_KEYS.map((k) => /** @type {[string, null]} */ ([`${this._pp(id)}${k}`, null]));
  }

  /**
   * Store the top-level state, all keys or none. Does nothing while another
   * tab's version is stored.
   */
  saveProjectMeta(id, doc) {
    if (this._deleted.has(id) || this._replacing.has(id) || this._isOutdated(id)) return;
    const base = this._base.get(id);
    const meta = this._metaText(doc);
    const entries = this._metaEntries(id, doc);
    // The old model keys are the only copy until the modules that adopted
    // them are stored.
    if (!this._unstored.get(id)?.size && !this._unreadable.has(id)) entries.push(...this._legacyEntries(id));
    const rev = base?.meta === meta ? null : uid();
    if (rev) entries.push(...this._revisionEntries(id, rev));
    try {
      writeAll(entries);
      if (base) { base.meta = meta; if (rev) base.rev = rev; }
      this._setFailure(`meta:${id}`, false);
    } catch (err) {
      if (!this._failures.has(`meta:${id}`)) console.error('[LocalAdapter] save failed', id, err);
      this._setFailure(`meta:${id}`, true);
    }
  }

  putModule(id, instanceId, state) {
    if (this._deleted.has(id)) return;
    if (!this._pending.has(id)) this._pending.set(id, new Map());
    this._pending.get(id).set(instanceId, state);
    this._pendingDel.get(id)?.delete(instanceId);
    this._setUnstored(id, instanceId, state);
  }

  removeModule(id, instanceId) {
    if (this._deleted.has(id)) return;
    this._pending.get(id)?.delete(instanceId);
    if (!this._pendingDel.has(id)) this._pendingDel.set(id, new Set());
    this._pendingDel.get(id).add(instanceId);
    this._setUnstored(id, instanceId, DELETED);
  }

  /** @private */
  _setUnstored(id, instanceId, value) {
    if (!this._unstored.has(id)) this._unstored.set(id, new Map());
    this._unstored.get(id).set(instanceId, value);
  }

  /** Whether a state taken from the queue is still the newest one. @private */
  _isNewest(id, instanceId, value) {
    return this._unstored.get(id)?.get(instanceId) === value
      && !this._pending.get(id)?.has(instanceId) && !this._pendingDel.get(id)?.has(instanceId);
  }

  /**
   * Drop any queued (unflushed) module writes/deletes for a project, so a
   * subsequent flush cannot resurrect data that was wiped out of band (reset).
   * @param {string} id
   */
  dropPending(id) {
    this._pending.delete(id);
    this._pendingDel.delete(id);
    this._unstored.delete(id); // a write still in flight is not queued again
    this._setFailure(`modules:${id}`, this._unreadable.has(id));
  }

  /**
   * Merge a partial update into a project's registry entry and persist.
   * Preserves the legacy cycle default-fill: an entry with no cycle after
   * the merge falls back to DEFAULT_CYCLE.
   * @param {string} id
   * @param {{name?:string, modified?:string, cycle?:string}} patch
   */
  updateProjectEntry(id, patch) {
    this._patchBaseEntry(id, patch);
    if (this._conflicts.has(id) || !this._registry().some((p) => p.id === id)) return;
    this._changeRegistry(`update:${id}`, (list) => list.map((p) => {
      if (p.id !== id) return p;
      const next = { ...p, ...patch };
      if (!next.cycle) next.cycle = DEFAULT_CYCLE;
      return next;
    }));
  }

  /**
   * Append a raw project-registry entry as-is (used by multi-project import).
   * Does NOT activate the project or stamp its own timestamps/status — the
   * caller supplies the full entry.
   * @param {import('./storage-adapter.js').ProjectEntry} entry
   */
  addProjectEntry(entry) {
    this._changeRegistry(`add:${entry.id}`, (list) => [...list.filter((p) => p.id !== entry.id), { ...entry }]);
  }

  /**
   * Write the queued module states to IndexedDB. Resolves only once every
   * write handed to IDB so far has committed — also those of an earlier,
   * not awaited call (the state manager's leading-edge flush). Without that,
   * `flushNow()` returned on an empty queue while the write was still in
   * flight, and a reload right after it lost the data.
   * @returns {Promise<void>}
   */
  async flush() {
    const prev = this._inflight;
    const cur = this._drainPending();
    this._inflight = Promise.all([prev, cur]).then(() => {});
    await this._inflight;
  }

  /** @private Drains the queues; never rejects (failed batches are re-queued). */
  async _drainPending() {
    const ids = new Set([...this._pending.keys(), ...this._pendingDel.keys()]);
    for (const id of ids) {
      if (this._replacing.has(id) || this._isOutdated(id)) continue;
      if (this._unreadable.has(id) && !(await this._isReadable(id))) continue;
      const batch = this._takeQueue(id);
      if (!batch) continue;
      this._announceModules(id, batch);
      const ended = this._watchWrite(id);
      const error = await this._idb.idbBatch(id, batch)
        .then(() => null, (err) => err ?? new Error('IndexedDB transaction aborted'));
      ended();
      this._settle(id, batch, error);
    }
  }

  /**
   * A project whose module states could not be read stays unwritten, unless
   * it turns out that nothing is stored that could be lost.
   * @private
   */
  async _isReadable(id) {
    let stored = null;
    try { stored = (await this._readStates(id)).size; } catch { /* still no answer */ }
    if (stored === 0) { this._unreadable.delete(id); return true; }
    // Gone from the map: the project is being opened again right now.
    if (this._unreadable.has(id)) {
      this._unreadable.set(id, stored !== null);
      this._notifyStatus();
    }
    return false;
  }

  /**
   * Report a write without an answer as not stored; `_settle` takes that back.
   * @returns {() => void} call it once the write has ended
   * @private
   */
  _watchWrite(id) {
    const timer = setTimeout(() => {
      if (this._unstored.get(id)?.size) this._setFailure(`modules:${id}`, true);
    }, this._limit);
    /** @type {any} */ (timer).unref?.(); // node: do not keep the test run alive
    return () => clearTimeout(timer);
  }

  /** @private */
  _takeQueue(id) {
    const puts = this._pending.get(id) || new Map();
    const deletes = this._pendingDel.get(id) || new Set();
    this._pending.delete(id);
    this._pendingDel.delete(id);
    return puts.size || deletes.size ? { puts, deletes } : null;
  }

  /**
   * Write a new revision if the batch really changes something. The workspace
   * rewrites all open modules on every tab change; that alone must not look
   * like an edit to other tabs.
   * @private
   */
  _announceModules(id, batch) {
    const { puts, deletes } = batch;
    const base = this._base.get(id);
    let changed = !base;
    if (base) {
      const changes = [...puts].filter(([k, state]) => !isKnown(base.modules.get(k), state)).map(([k]) => k)
        .concat([...deletes].filter((k) => base.modules.has(k)));
      // Copied now, with the write, and known again once that is committed.
      batch.copies = new Map(changes.filter((k) => puts.has(k)).map((k) => [k, known(puts.get(k))]));
      for (const k of changes) base.modules.set(k, UNKNOWN);
      changed = changes.length > 0;
    }
    if (changed) this._bumpRevision(id);
  }

  /**
   * A batch was committed, or failed and is queued again.
   * @private
   */
  _settle(id, batch, err) {
    if (!err) {
      this._markStored(id, batch);
      this._setFailure(`modules:${id}`, false);
      this._releaseHeld(id);
      return;
    }
    if (!this._failures.has(`modules:${id}`)) console.error('[LocalAdapter] IDB flush failed', id, err);
    // Nothing queued again: a newer write took its place.
    if (this._requeue(id, batch)) this._setFailure(`modules:${id}`, true);
  }

  /** @private @param {string} id @param {{puts: Map<string, object>, deletes: Set<string>, copies?: Map<string, any>}} batch */
  _markStored(id, { puts, deletes, copies }) {
    const base = this._base.get(id);
    for (const [k, state] of puts) {
      if (!this._isNewest(id, k, state)) continue;
      this._unstored.get(id).delete(k);
      if (copies?.has(k)) base?.modules.set(k, copies.get(k)); // else: rewritten unchanged
    }
    for (const k of deletes) {
      if (!this._isNewest(id, k, DELETED)) continue;
      this._unstored.get(id).delete(k);
      base?.modules.delete(k);
    }
  }

  /**
   * Queue a batch again, except what was superseded in the meantime.
   * @returns {boolean} whether anything was queued
   * @private
   */
  _requeue(id, { puts, deletes }) {
    const states = [...puts].filter(([k, state]) => this._isNewest(id, k, state));
    const removed = [...deletes].filter((k) => this._isNewest(id, k, DELETED));
    for (const [k, state] of states) this.putModule(id, k, state);
    for (const k of removed) this.removeModule(id, k);
    return states.length + removed.length > 0;
  }

  /**
   * Synchronous best-effort flush for page-unload handlers. Drains the pending
   * queues by issuing their IDB writes *synchronously* (see idbBatchSync) so a
   * reload/restart that fires beforeunload but tears the page down before an
   * awaited/debounced flush can run still commits the data (Bug 012). Any queue
   * whose write could not be issued synchronously (DB not open yet) is left
   * intact so the normal async flush path can still pick it up.
   * @returns {void}
   */
  flushSync() {
    const ids = new Set([...this._pending.keys(), ...this._pendingDel.keys()]);
    for (const id of ids) {
      if (this._replacing.has(id) || this._unreadable.has(id) || this._isOutdated(id)) continue;
      const batch = this._takeQueue(id);
      if (!batch) continue;
      this._announceModules(id, batch);
      const done = new Promise((resolve) => {
        const ended = this._watchWrite(id);
        const settled = (err) => { ended(); this._settle(id, batch, err); resolve(undefined); };
        if (this._idb.idbBatchSync(id, batch, settled)) return;
        ended();
        this._requeue(id, batch); // not open yet: the async flush() can retry
        resolve(undefined);
      });
      this._inflight = Promise.all([this._inflight, done]).then(() => {});
    }
  }

  async deleteProject(id) {
    this._deleted.add(id);
    this._forget(id);
    // The revision first: it tells a deleted project from a dropped one (see
    // _wasDropped). Then the registry: another tab that sees the other keys
    // vanish must already find the project gone, and a crash in between leaves
    // no entry without data.
    try { localStorage.removeItem(this._revKey(id)); } catch { /* storage blocked: nothing to remove */ }
    this._changeRegistry(`delete:${id}`, (list) => list.filter((p) => p.id !== id));
    const prefix = this._pp(id);
    for (const k of storageKeys()) if (k.startsWith(prefix)) localStorage.removeItem(k);
    try {
      await this._idb.openDB();
      // That may have taken long: another tab may have kept the project.
      if (!this._registry().some((p) => p.id === id)) await this._idb.idbDeleteAllForProject(id);
    } catch (err) { console.error('[LocalAdapter] IDB delete failed', err); }
  }

  /** @override */
  async exportProjectDocs(ids, open) {
    const out = [];
    for (const id of ids) {
      // Neither version can stand for the other when another tab saved its own,
      // or when stored modules are missing here (opened empty in their place).
      const both = this._isOutdated(id) || this._unreadable.has(id);
      const mine = this._held.get(id) ?? (open?.id === id && this._isUnsaved(id) ? open.doc : null);
      let incomplete = false;
      const stored = mine && !both ? null : await this._readDoc(id, () => { incomplete = true; });
      if (stored && !(mine && incomplete)) out.push({ id, ...stored, incomplete });
      if (mine) out.push({ id, ...mine, incomplete });
    }
    return out;
  }

  async importProjectDoc(id, doc) { await this.replaceProjects([{ id, doc }]); }

  /**
   * Both stores change together: localStorage is written inside the IndexedDB
   * transaction, once that has accepted every module state, and put back if
   * the commit fails.
   * @override
   * @param {import('./storage-adapter.js').ProjectReplacement[]} items
   * @param {Array<[string, string]>} [extra]
   * @param {import('./storage-adapter.js').ReplaceOptions} [options]
   */
  async replaceProjects(items, extra = [], { expectedProjects, beforeReplace } = {}) {
    if (expectedProjects) throw new Error('Conditional replacement requires the revisioned namespace');
    const ids = items.map((i) => i.id);
    const queues = new Map(ids.map((id) => [id, this._takeQueue(id)]));
    for (const id of ids) this._replacing.add(id);
    const revs = new Map(ids.map((id) => [id, uid()]));
    let undo = null;
    /** @type {any[]} */
    let added = [];
    try {
      await this._idb.idbReplaceProjects(new Map(items.map(({ id, doc }) => [id, doc.moduleStates || {}])), () => {
        beforeReplace?.();
        const entries = [...extra];
        const listed = items.filter((i) => i.entry).map((i) => i.entry);
        if (listed.length) {
          const list = this._registry();
          added = listed.filter((entry) => !list.some((p) => p.id === entry.id));
          for (const entry of listed) {
            const at = list.findIndex((p) => p.id === entry.id);
            if (at < 0) list.push(entry); else list[at] = { ...list[at], ...entry };
          }
          entries.push([`${this._P}projects`, JSON.stringify(list)]);
        }
        for (const { id, doc, renewLocalBinding } of items) {
          entries.push(...this._metaEntries(id, doc), ...this._legacyEntries(id),
            ...this._revisionEntries(id, revs.get(id), renewLocalBinding));
        }
        undo = writeAll(entries);
      });
    } catch (err) {
      /** @type {(() => void)|null} */ (undo)?.();
      // Another tab may have changed the registry since: take out only the new entries.
      if (undo && added.length) {
        this._changeRegistry(`undo:${uid()}`, (list) => list.filter((p) => !added.some((entry) => entry.id === p.id)));
      }
      for (const [id, batch] of queues) if (batch) this._requeue(id, batch);
      throw err;
    } finally {
      for (const id of ids) this._replacing.delete(id);
    }
    if (items.some((i) => i.entry)) this._registryChanges.clear();
    for (const { id, doc, entry } of items) {
      const batch = queues.get(id);
      if (batch) this._markStored(id, batch); // replaced, not to be written any more
      const base = this._base.get(id);
      if (base) {
        this._base.set(id, {
          entry: { ...base.entry, ...entry }, rev: revs.get(id), meta: this._metaText(doc),
          modules: new Map(Object.entries(doc.moduleStates || {}).map(([k, state]) => [k, known(state)])),
        });
      }
      this._deleted.delete(id);
      this._conflicts.delete(id);
      this._held.delete(id);
      this._unreadable.delete(id);
      this._failures.delete(`meta:${id}`);
      this._failures.delete(`modules:${id}`);
    }
    this._notifyStatus();
  }

  /**
   * Migrate legacy single-project layout (un-namespaced keys like
   * `${prefix}projectMeta`) into a project namespace. Idempotent; called
   * from the constructor and safe to call repeatedly.
   */
  migrateLegacyIfNeeded() {
    if (this.listProjects().length > 0) return;
    const legacyMeta = readItem(`${this._P}projectMeta`);
    if (!legacyMeta) return;
    const id = this.createProject(JSON.parse(legacyMeta).name || 'Neues Projekt', DEFAULT_CYCLE);
    const p = this._pp(id);
    const modulePrefix = `${this._P}module_`;
    const keys = ['projectMeta', 'phases', 'phaseAchievement', 'phaseAchievementHistory', 'version']
      .map((k) => `${this._P}${k}`)
      .concat(storageKeys().filter((k) => k.startsWith(modulePrefix)));
    for (const key of keys) {
      const value = readItem(key);
      if (value && writeItem(`${p}${key.slice(this._P.length)}`, value)) localStorage.removeItem(key);
    }
  }
}

export { RevisionedLocalAdapter } from './revisioned-local-adapter.js';
