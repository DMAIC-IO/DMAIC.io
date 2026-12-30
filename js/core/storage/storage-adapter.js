import { VERSION } from '../version.js';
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

/**
 * @typedef {Omit<ProjectDoc, 'moduleStates'>} ProjectStructure
 * @typedef {{ revision: string, value: object|null }} RevisionedInstance
 * @typedef {{ status: 'missing' } | { status: 'current', projectId: string, incarnation: string, writable: boolean, structure: { revision: string, value: ProjectStructure }, instances: Map<string, RevisionedInstance>, unassignedStates?: Record<string, object> }} RevisionedProject
 * @typedef {{ instanceId: string, expectedRevision: string|null, value: object|null, view?: { keys: string[], changed: Record<string, unknown>, removed: string[] } }} InstanceChange
 * @typedef {{ projectId: string, incarnation: string, operationId: string, abortOnTimeout?: boolean, structure?: { expectedRevision: string, value: ProjectStructure }, expectedInstances?: ReadonlyMap<string, string>, instances: InstanceChange[] }} CommitRequest
 * @typedef {{ status: 'committed', operationId: string, structureRevision: string, instanceRevisions: Map<string, string>, instanceViews: Map<string, Record<string, unknown>> }} CommittedProject
 * @typedef {{ incarnation: string, structureRevision: string, instanceRevisions: Map<string, string>, requireWritable?: boolean }} ExpectedProject
 * @typedef {Map<string, ExpectedProject>} ExpectedProjects
 * @typedef {{ id: string, doc: Partial<ProjectDoc>, entry?: ProjectEntry, renewLocalBinding?: boolean }} ProjectReplacement
 * @typedef {{ projectId: string, instanceIds?: string[], structureChanged: boolean }} StoreNotice
 * @typedef {() => 'cancelled'|'conflict'|null} BeforeCommit
 * @typedef {CommittedProject | { status: 'conflict', aborted?: true } | { status: 'missing'|'read_only'|'unconfirmed'|'cancelled' }} CommitOutcome
 */

/**
 * Project structure as persisted and exported, with defaults for early files.
 * @param {Partial<ProjectStructure>} doc
 * @returns {ProjectStructure}
 */
export function projectStructure(doc) {
  return {
    projectMeta: doc.projectMeta ?? {},
    phases: doc.phases ?? {},
    phaseAchievement: doc.phaseAchievement ?? {},
    phaseAchievementHistory: doc.phaseAchievementHistory ?? {},
    chartEdits: doc.chartEdits ?? {},
    dashboard: doc.dashboard ?? null,
    version: doc.version || VERSION,
  };
}

/**
 * Reconstruct the stored model after a commit. Its confirmed view can differ
 * from the candidate's, because another writer may have moved the view.
 * @param {object|null} value
 * @param {string[]} viewKeys
 * @param {CommittedProject} outcome
 * @param {string} instanceId
 * @returns {object|null}
 */
export function committedInstanceValue(value, viewKeys, outcome, instanceId) {
  if (value === null) return null;
  const content = { ...value };
  for (const key of viewKeys) delete content[key];
  return { ...content, ...outcome.instanceViews.get(instanceId) };
}

const NI = (name) => { throw new Error(`StorageAdapter.${name}() not implemented`); };

/**
 * @typedef {{ id?: string, lineage?: string, revision: number, value: object, browserBase: object|null,
 *   browserEdits?: Record<string, string> }} ImportedSettings
 * @typedef {{ expectedProjects?: ExpectedProjects, beforeReplace?: () => void, importedSettings?: object }} ReplaceOptions
 */

/**
 * Abstract persistence + project-registry seam. Exactly one concrete adapter
 * is wired per build.
 */
export class StorageAdapter {
  /** @type {boolean} True only for adapters that manage a project registry. */
  supportsMultiProject = false;

  /** @type {boolean} Whether the adapter can confirm atomic revision-checked writes. */
  supportsRevisionedWrites = false;

  /** @type {boolean} Whether project lifecycle and normal writes share the revisioned store. */
  get usesRevisionedProjectStore() { return this.supportsRevisionedWrites; }

  /** @returns {string|undefined} namespace for global browser metadata */
  getBrowserPrefix() { return undefined; }

  /** @returns {object|null|undefined} browser settings, or undefined for the legacy storage path */
  readBrowserSettings() { return undefined; }

  /** @param {object} _base @param {object} _value @returns {boolean|undefined} undefined for the legacy storage path */
  writeBrowserSettings(_base, _value) { return undefined; }

  /** Await the authoritative registry before deciding whether to create a project. */
  async readyRevisionedRegistry() { await this.ready(); }

  /**
   * Record the snapshot adopted by the current session for lifecycle operations.
   * @param {Extract<RevisionedProject, {status: 'current'}>} _snapshot
   */
  bindRevisionedProject(_snapshot) {}

  /**
   * Retrieve the project structure and revisioned states in one snapshot.
   * @param {string} _projectId
   * @param {{ instanceIds?: string[] }} [_options]
   * @returns {Promise<RevisionedProject>}
   */
  async readRevisionedProject(_projectId, _options) { return NI('readRevisionedProject'); }

  /**
   * Apply changes under the expected revisions and lifecycle of the project.
   * Retrying a confirmed operation ID returns its original receipt.
   * @param {CommitRequest} _request
   * @param {BeforeCommit} [_beforeCommit] Recheck the caller and its local base after waiting for the Store.
   * @returns {Promise<CommitOutcome>}
   */
  async commitProject(_request, _beforeCommit) { return NI('commitProject'); }

  /**
   * Retrieve a persisted receipt by the original project and operation IDs.
   * @param {string} _projectId
   * @param {string} _incarnation
   * @param {string} _operationId
   * @returns {Promise<CommittedProject|null|undefined>} Null means an authoritative absence.
   * Undefined means a submission is still in flight and absence is inconclusive.
   */
  async readCommitOutcome(_projectId, _incarnation, _operationId) { return NI('readCommitOutcome'); }

  /** @returns {ProjectEntry[]} */
  listProjects() { return NI('listProjects'); }
  /** @returns {string|null} */
  getActiveProjectId() { return NI('getActiveProjectId'); }
  /** @param {string} _id @returns {void} */
  setActiveProjectId(_id) { return NI('setActiveProjectId'); }
  /** @param {string} _name @param {string} [_cycle] @returns {string} */
  createProject(_name, _cycle) { return NI('createProject'); }
  /** @param {string} _id @param {string} _status @returns {void|Promise<void>} */
  setProjectStatus(_id, _status) { return NI('setProjectStatus'); }
  /** @param {number} _from @param {number} _to @returns {void} */
  reorderProjects(_from, _to) { return NI('reorderProjects'); }
  /** @param {string} _id @returns {Promise<void>} */
  async deleteProject(_id) { return NI('deleteProject'); }
  /** @param {string} _id @returns {Promise<LoadedProjectDoc|null>} */
  async loadProjectDoc(_id) { return NI('loadProjectDoc'); }
  /** @param {string} _id @param {ProjectStructure} _doc @returns {void} */
  saveProjectMeta(_id, _doc) { return NI('saveProjectMeta'); }
  /** @param {string} _id @param {string} _instanceId @param {object} _state @returns {void} */
  putModule(_id, _instanceId, _state) { return NI('putModule'); }
  /** @param {string} _id @param {string} _instanceId @returns {void} */
  removeModule(_id, _instanceId) { return NI('removeModule'); }
  /** Drop any queued (unflushed) module writes/deletes for a project. @param {string} _id @returns {void} */
  dropPending(_id) { return NI('dropPending'); }
  /** Append a raw project-registry entry without activating it or stamping timestamps. @param {ProjectEntry} _entry @returns {void} */
  addProjectEntry(_entry) { return NI('addProjectEntry'); }
  /** Merge a partial update into a project's entry. @param {string} _id @param {Partial<ProjectEntry>} _patch @returns {void} */
  updateProjectEntry(_id, _patch) { return NI('updateProjectEntry'); }
  /** @returns {Promise<void>} */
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
   * Start a prepared revision-checked write synchronously in an unload handler.
   * @param {CommitRequest} _request
   * @param {(outcome: CommitOutcome) => void} _settled
   * @returns {boolean} whether a transaction began
   */
  commitProjectSync(_request, _settled) { return false; }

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
   * @param {(notice?: StoreNotice) => void} _onRemoteChange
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
  /** Subscribe to changes in the confirmed project list. @param {() => void} _cb */
  onRegistryChange(_cb) {}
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
   * Replace projects and the associated browser settings in one operation.
   * @param {ProjectReplacement[]} items
   *   entry: added to the registry or merged into the existing entry.
   *   renewLocalBinding: replace the browser identity together with the project.
   * @param {Array<[string, string]>} [extra] localStorage keys written along
   * @param {ReplaceOptions} [options]
   * @returns {Promise<void>} rejects when nothing was changed
   */
  async replaceProjects(items, extra = [], { expectedProjects, beforeReplace } = {}) {
    if (expectedProjects) return NI('conditional replaceProjects');
    beforeReplace?.();
    for (const { id, doc, entry } of items) {
      await this.importProjectDoc(id, { ...projectStructure(doc), moduleStates: doc.moduleStates ?? {} });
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
  /** @param {string} _id @param {ProjectDoc} _doc @returns {Promise<void>} */
  async importProjectDoc(_id, _doc) { return NI('importProjectDoc'); }
}
