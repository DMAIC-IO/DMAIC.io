import { writeAll } from './local-store.js';

/**
 * @typedef {{ id: string, name: string, cycle?: string, created: string, modified: string, status: string }} ProjectEntry
 * @typedef {{ projectMeta: object, phases: object, phaseAchievement: object, phaseAchievementHistory: object, chartEdits: object, dashboard: object|null, version: string, moduleStates: Object<string,object> }} ProjectDoc
 * @typedef {{ kind: 'phase', phaseId: string } | { kind: 'module', instanceId: string, phaseId: string }} LastRoute
 *   The phase or module last shown in a project.
 * @typedef {ProjectDoc & { models?: object, optimizations?: object }} LoadedProjectDoc
 *   Gelesenes Dokument: trägt die Altschlüssel `models`/`optimizations`, solange
 *   ein Altstand sie im Speicher hat (Eingabe von `core/project-models.js`).
 */

/** @typedef {'current'|'stale'|'pending'|'unavailable'} StoredModuleStatus */

const NI = (name) => { throw new Error(`StorageAdapter.${name}() not implemented`); };

/**
 * Abstract persistence + project-registry seam. Exactly one concrete adapter
 * is wired per build (LocalAdapter on web; Excel/Graph adapters downstream).
 */
export class StorageAdapter {
  /** @type {boolean} True only for adapters that manage a project registry. */
  supportsMultiProject = false;

  listProjects() { return NI('listProjects'); }
  getActiveProjectId() { return NI('getActiveProjectId'); }
  setActiveProjectId(_id) { return NI('setActiveProjectId'); }
  createProject(_name, _cycle) { return NI('createProject'); }
  setProjectStatus(_id, _status) { return NI('setProjectStatus'); }
  reorderProjects(_from, _to) { return NI('reorderProjects'); }
  async deleteProject(_id) { return NI('deleteProject'); }
  async loadProjectDoc(_id) { return NI('loadProjectDoc'); }
  saveProjectMeta(_id, _doc) { return NI('saveProjectMeta'); }
  putModule(_id, _instanceId, _state) { return NI('putModule'); }
  removeModule(_id, _instanceId) { return NI('removeModule'); }
  /** Drop any queued (unflushed) module writes/deletes for a project. */
  dropPending(_id) { return NI('dropPending'); }
  /** Append a raw project-registry entry without activating it or stamping timestamps. */
  addProjectEntry(_entry) { return NI('addProjectEntry'); }
  /** Merge a partial update into a project's registry entry and persist. */
  updateProjectEntry(_id, _patch) { return NI('updateProjectEntry'); }
  async flush() { return NI('flush'); }
  /**
   * Optional synchronous best-effort flush for page-unload handlers. Adapters
   * that back module state with an async store (e.g. IndexedDB) should commit
   * pending writes synchronously here so data survives an immediate
   * reload/restart. Default: no-op (callers fall back to {@link flush}).
   * @returns {void}
   */
  flushSync() {}

  /**
   * Non-portable browser identity of the loaded project. Local adapters
   * invalidate it when different contents replace that project.
   * @param {string} _id
   * @returns {string|null} null when no reliable local binding is available
   */
  readLocalProjectBinding(_id) { return null; }

  /**
   * Opt-in comparison of one cached module with its committed value. Adapters
   * without such a read or a reliable scope must not claim equality.
   * @param {string} _id
   * @param {string} _instanceId
   * @param {object|null} _expected
   * @param {() => boolean} _stillCurrent whether the caller still owns this check
   * @returns {Promise<StoredModuleStatus>}
   */
  async checkStoredModuleState(_id, _instanceId, _expected, _stillCurrent) { return 'unavailable'; }

  /**
   * Opaque LocalStorage key for a named, non-portable project metadata slot.
   * @param {string} _id
   * @param {string} _name
   * @returns {string|null} local adapters may provide a project-scoped key
   */
  localProjectMetadataKey(_id, _name) { return null; }

  /**
   * Where the user last was in a project (view position, not project data):
   * never part of the project document or its export.
   * Default: nothing remembered.
   * @param {string} _id project id
   * @returns {LastRoute|null}
   */
  readLastRoute(_id) { return null; }

  /**
   * Remember where the user is in a project. Default: not remembered.
   * @param {string} _id project id
   * @param {LastRoute} _route
   * @returns {void}
   */
  writeLastRoute(_id, _route) {}

  /**
   * Resolve once the adapter is ready for synchronous writes. Adapters backed
   * by an async store open their connection lazily; until that connection is
   * up, {@link flushSync} cannot issue anything and an unload falls back to
   * the async path the browser may discard. Boot awaits this so no edit can
   * be made before the store can be written to synchronously.
   * Default: ready immediately.
   * @returns {Promise<void>}
   */
  async ready() {}

  /**
   * Register a callback fired when the backing store changes remotely
   * (another client/co-author wrote). Returns an unsubscribe function.
   * @param {() => void} _onRemoteChange
   * @returns {() => void}
   */
  subscribe(_onRemoteChange) { return NI('subscribe'); }

  // ─── When saving does not work ──────────────────────────────
  // Adapters without these cases keep the defaults.

  /**
   * @param {string} _id
   * @returns {{ failing: boolean, conflict: null|'changed'|'deleted', restorable?: boolean }}
   *   failing: something could not be stored; conflict: another tab changed or
   *   deleted the project, this one no longer writes it; restorable: the project
   *   was opened without its module states, and they can be read by now
   */
  getStatus(_id) { return { failing: false, conflict: null }; }
  /**
   * @param {() => void} _cb
   * @returns {() => void} unsubscribe
   */
  onStatusChange(_cb) { return () => {}; }
  /** The top-level state as this tab would write it right after loading. */
  markLoaded(_id, _doc) {}
  /** Whether the open project has content that differs from what this tab loaded or stored last. */
  hasEdits(_id, _doc) { return false; }
  /**
   * The user leaves the project. Unstored edits are kept in memory, and the
   * next load returns them.
   */
  leaveProject(_id, _doc) {}
  /** Whether edits of projects the user left exist only in memory. */
  hasHeldEdits() { return false; }
  /** Whether stored module states are missing in memory because they could not be read. */
  isPartlyLoaded(_id) { return false; }
  /** Try again to write what could not be stored. */
  async retry() { await this.flush(); }

  /**
   * Replace projects completely. LocalAdapter changes all or nothing.
   * @param {Array<{ id: string, doc: ProjectDoc, entry?: ProjectEntry, renewLocalBinding?: boolean }>} items
   *   entry: added to the registry or merged into the existing entry.
   *   renewLocalBinding: replace the browser identity together with the project.
   * @param {Array<[string, string]>} [extra] localStorage keys written along
   * @returns {Promise<void>} rejects when nothing was changed
   */
  async replaceProjects(items, extra = []) {
    for (const { id, doc, entry } of items) {
      await this.importProjectDoc(id, doc);
      if (!entry) continue;
      if (this.listProjects().some((p) => p.id === id)) this.updateProjectEntry(id, entry);
      else this.addProjectEntry(entry);
    }
    writeAll(extra);
  }

  /**
   * @param {string[]} _ids
   * @param {{ id: string, doc: ProjectDoc }} [_open] the open project as it is in memory
   * @returns {Promise<Array<ProjectDoc & { id: string, incomplete?: boolean }>>}
   *   LocalAdapter: what exists only in memory comes from there. A project may
   *   appear twice (stored version, this tab's version) when neither contains
   *   the other; `incomplete`: module states could not be read.
   */
  async exportProjectDocs(_ids, _open) { return NI('exportProjectDocs'); }
  async importProjectDoc(_id, _doc) { return NI('importProjectDoc'); }
}
