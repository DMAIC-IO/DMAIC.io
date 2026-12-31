/**
 * D.Mike — State Manager (state-manager.js)
 * Centralized state management and persistence.
 *
 * The browser keeps revisioned project structure and module states in IndexedDB.
 * Settings and browser-local metadata are stored per app minor version.
 * The synchronous application API projects the confirmed store and local drafts.
 *
 * State structure (cycle-scoped — keys depend on the project's cycle):
 * {
 *   version: '0.6.0',
 *   settings: { language, theme, … },
 *   phases: { data, …<methodology phases>, extras },        // arrays of module instances
 *   phaseAchievement: { …<methodology phases> },             // 0–100, no data/extras
 *   phaseAchievementHistory: { …<methodology phases>: [{t,v}, …] }, // ZEG timeline
 *   projectMeta: { name, cycle, created, modified }          // cycle: 'dmaic' | 'dmadv' | …
 * }
 */

import { uid } from './uid.js';
import { cloneState, sameState } from './plain-state.js';
import { cyrb53 } from './hash.js';
import { stripPaths } from './view-fields.js';
import { VERSION } from './version.js';
import { stripPatch } from './version-utils.js';
import { ImportError, readImportFile } from './import-file.js';
import { assertImportQuota, createImportBudget, importStorageBytes, measureImportData } from './import-limits.js';
import { checkPreparedProjectData } from './project-import-data.js';
import { instanceModuleIds, redactImportedModuleStates, redactModuleStates } from './redact.js';
import { adoptProjectModels, hasLegacyProjectModels } from './project-models.js';
import { idbDeleteAllForProject } from './idb-store.js';
import { LocalAdapter } from './storage/local-adapter.js';
import { RevisionedSession } from './storage/revisioned-session.js';
import { readItem, writeItem, storageKeys } from './storage/local-store.js';
import { readBrowserSettings } from './storage/revisioned-settings.js';
import { mergeSettings } from './storage/merge-settings.js';
import { deepFreeze } from './deep-freeze.js';
import {
  DEFAULT_CYCLE,
  getCycle,
  getPhaseIds,
  getAllPhaseIds,
} from './cycles/cycles.js';

/**
 * @typedef {{id: string, epoch: number, revisions?: import('./storage/storage-adapter.js').ExpectedProjects,
 *   structureDraft?: RevisionedSession['structureDraft'], drafts?: RevisionedSession['drafts']}} ProjectImportTarget
 * @typedef {import('./import-file.js').PreparedProjectImport} PreparedProjectImport
 * @typedef {{ expectedProject?: ProjectImportTarget, signal?: AbortSignal, estimate?: () => Promise<StorageEstimate>,
 *   onCommitting?: () => void }} ProjectImportOptions
 */
/** @typedef {import('./storage/revisioned-session.js').CurrentProject} CurrentProject */
/** @typedef {import('./storage/revisioned-session.js').ProjectMerge & {
 *   getConflict?: ReturnType<typeof import('./project-merge/coordinator.js').createProjectMerge>['getConflict']
 * }} ProjectMerge */
/** @typedef {import('./storage/storage-adapter.js').ProjectStructure} ProjectStructure */
/** @typedef {import('./storage/storage-adapter.js').StoreNotice} StoreNotice */

// Storage prefix is namespaced per MAJOR.MINOR so that multiple D.Mike
// versions deployed under the same domain (e.g. /v0.2/, /v0.3/) keep their
// data fully isolated. PATCH releases share storage with their MAJOR.MINOR.
const GLOBAL_PREFIX = `dmike_v${stripPatch(VERSION)}_`;
const AUTOSAVE_DELAY = 2000;      // debounce for localStorage-backed top-level state
const IDB_FLUSH_DELAY = 100;      // longest wait of a changed module state for its IDB write
const RETRY_DELAY = 10000;        // next attempt after a failed save
const WRITE_LIMIT = 15000;        // longest wait for pending writes inside an operation

const copy = (value) => JSON.parse(JSON.stringify(value));

/**
 * Generate a short random ID for projects.
 * @returns {string}
 */
function genId() {
  return uid();
}

/**
 * Copy of a two-level edits map (`owner -> chartKey -> {key: value}`) with one
 * edit applied. An empty value ('' / null / undefined) removes the key; empty
 * chart and owner entries are pruned. `false` is a value.
 * @param {object|undefined} all
 * @param {string} ownerId - instance id or tile id
 * @param {string} chartKey
 * @param {string} key
 * @param {any} value
 * @returns {object}
 */
export function withChartEdit(all, ownerId, chartKey, key, value) {
  const next = { ...(all || {}) };
  const owner = { ...(next[ownerId] || {}) };
  const entry = { ...(owner[chartKey] || {}) };
  if (value === '' || value == null) delete entry[key];
  else entry[key] = value;
  if (Object.keys(entry).length) owner[chartKey] = entry; else delete owner[chartKey];
  if (Object.keys(owner).length) next[ownerId] = owner; else delete next[ownerId];
  return next;
}

/**
 * Copy plain objects and arrays, reading through any proxy, so that
 * structuredClone accepts the result. Everything else (Date, Map, typed
 * arrays, primitives incl. NaN) is passed on unchanged for structuredClone.
 * @param {*} value
 * @param {WeakMap<object, *>} [seen] cycle guard
 * @returns {*}
 */
function unwrapProxies(value, seen = new WeakMap()) {
  if (value === null || typeof value !== 'object') return value;
  if (seen.has(value)) return seen.get(value);
  if (Array.isArray(value)) {
    const out = [];
    seen.set(value, out);
    for (const item of value) out.push(unwrapProxies(item, seen));
    return out;
  }
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return value;
  const out = {};
  seen.set(value, out);
  for (const [k, v] of Object.entries(value)) out[k] = unwrapProxies(v, seen);
  return out;
}

/** Synchronous project state and settings over the selected persistence adapter. */
export class StateManager {
  /**
   * @param {EventBus} eventBus
   * @param {import('./storage/storage-adapter.js').StorageAdapter} [adapter]
   *   Persistence + project-registry seam. Kernel supplies the browser configuration.
   */
  constructor(eventBus, adapter = new LocalAdapter()) {
    this._eventBus = eventBus;
    this._adapter = adapter;
    this._browserPrefix = adapter.getBrowserPrefix?.() ?? GLOBAL_PREFIX;
    /** @type {RevisionedSession|null} */
    this._revisioned = null;
    /** @type {Map<string, RevisionedSession>} */
    this._heldSessions = new Map();
    /** @type {ProjectMerge|null} */
    this._projectMerge = null;
    this._revisionedReadFailed = false;
    this._state = this._defaultState();
    this._saveTimer = null;
    this._projectId = null;
    this._projectEpoch = 0;
    /** @type {import('./module-registry.js').ModuleRegistry | null} */
    this._moduleRegistry = null;

    // Module-state cache (synchronous façade in front of the adapter's IDB).
    /** @type {Map<string, object>} */
    this._moduleCache = new Map();
    /** Test aid, see guardModuleCache. */
    this._guardCache = false;
    this._flushTimer = null;

    this._unsub = null;           // adapter.subscribe() teardown handle
    this._applyingRemote = false; // true while applying a remote change (suppresses write-back)

    /** @type {Set<() => void>} Haken, die ausstehende Arbeit der Module in den Speicher schreiben */
    this._pendingWorkHooks = new Set();

    /** Settings as this tab loaded or wrote them last (see mergeSettings). */
    this._settingsBase = {};
    this._settingsFailed = false;
    /** Project status as this tab knows it; counts while another tab's version is stored. */
    this._knownStatus = 'active';
    /** @type {Map<string, { request: import('./storage/storage-adapter.js').CommitRequest,
     *   settled: (receipt: import('./storage/storage-adapter.js').CommitOutcome) => Promise<void>,
     *   beforeCommit: import('./storage/storage-adapter.js').BeforeCommit, recovering?: boolean }>} */
    this._agentReceipts = new Map();
    /** @type {{ unsaved: boolean, conflict: null|'changed'|'deleted', restorable: boolean }} last reported */
    this._storageStatus = { unsaved: false, conflict: null, restorable: false };
    this._retryTimer = null;
    this._reloading = false;
    /** True until the first project is open: the defaults must not be stored over it. */
    this._starting = false;
    /** @type {Promise<unknown>} end of the last queued project operation */
    this._operations = Promise.resolve();
    this._exportIncomplete = false;
    this._writeLimit = WRITE_LIMIT;
    this._adapter.onStatusChange?.(() => this._reportStorageStatus());
    this._adapter.onRegistryChange?.(() => this._eventBus?.emit('project:registry-changed'));
    this._eventBus?.on?.('project:conflict', ({ projectId }) => {
      if (this._projectId === projectId) this._reportStorageStatus();
    });

    this._installUnloadFlush();
  }

  /**
   * Run an operation that spans several steps of one project (open, import,
   * delete …) after those already running, so that none finds another project
   * open when it continues. An operation must not wait for another queued one:
   * inside, use the private variants.
   * @template T
   * @param {() => Promise<T>} operation
   * @returns {Promise<T>}
   * @private
   */
  _enqueue(operation) {
    const result = this._operations.then(operation);
    this._operations = result.catch(() => {}); // an error must not stop the next one
    return result;
  }

  /**
   * Wait for a write inside an operation, but not for one that hangs: it must
   * not block this and all later operations. What is not stored stays in memory.
   * @param {Promise<unknown>} writing
   * @returns {Promise<void>}
   * @private
   */
  async _withinLimit(writing) {
    let timer;
    const limit = new Promise((resolve) => { timer = setTimeout(resolve, this._writeLimit); });
    try { await Promise.race([writing, limit]); } finally { clearTimeout(timer); }
  }

  /** @returns {boolean} whether the adapter supports revision-checked commits */
  get supportsRevisionedWrites() {
    return this._adapter.supportsRevisionedWrites === true && this._adapter.usesRevisionedProjectStore !== false;
  }

  /** @param {string} projectId @param {{ instanceIds?: string[] }} [options] */
  readRevisionedProject(projectId, options) { return this._adapter.readRevisionedProject(projectId, options); }

  /** @param {import('./storage/storage-adapter.js').CommitRequest} request
   * @param {import('./storage/storage-adapter.js').BeforeCommit} [beforeCommit]
   */
  commitProject(request, beforeCommit) { return this._adapter.commitProject(request, beforeCommit); }

  /**
   * Intercept the asynchronous adapter entry point for the opt-in browser tests.
   * @param {(request: import('./storage/storage-adapter.js').CommitRequest,
   *   commit: () => Promise<import('./storage/storage-adapter.js').CommitOutcome>) =>
   *   Promise<import('./storage/storage-adapter.js').CommitOutcome>} wrap
   */
  interceptProjectCommitForTests(wrap) {
    if (new URLSearchParams(location.search).get('e2e') !== '1') {
      throw new Error('Project commit interception requires ?e2e=1');
    }
    const adapter = this._adapter;
    const commit = adapter.commitProject.bind(adapter);
    adapter.commitProject = (request, beforeCommit) => wrap(request, () => commit(request, beforeCommit));
  }

  /**
   * Intercept imports immediately before the adapter starts the replacement transaction.
   * @param {(replace: () => Promise<void>) => Promise<void>} wrap
   */
  interceptProjectImportForTests(wrap) {
    if (new URLSearchParams(location.search).get('e2e') !== '1') {
      throw new Error('Project import interception requires ?e2e=1');
    }
    const adapter = this._adapter;
    const replace = adapter.replaceProjects.bind(adapter);
    adapter.replaceProjects = (items, extra, options) => {
      const commit = () => replace(items, extra, options);
      return items.some(item => item.renewLocalBinding) ? wrap(commit) : commit();
    };
  }

  /** @param {string} projectId @param {string} incarnation @param {string} operationId */
  readCommitOutcome(projectId, incarnation, operationId) {
    return this._adapter.readCommitOutcome(projectId, incarnation, operationId);
  }

  /** Refresh a run's confirmed base while preserving independent session drafts.
   * @param {string} projectId
   * @param {string[]|undefined} instanceIds
   * @param {() => void} assertScope
   * @param {(instanceIds: string[]) => void} [captureInputs]
   */
  async synchronizeAgentProject(projectId, instanceIds, assertScope, captureInputs) {
    const session = this._revisioned;
    if (!session || session.projectId !== projectId) return { status: /** @type {const} */ ('missing') };
    let selection = instanceIds;
    for (;;) {
      assertScope();
      const before = session.confirmed;
      const snapshot = await this.readRevisionedProject(projectId, selection ? { instanceIds: selection } : undefined);
      assertScope();
      if (session !== this._revisioned) return { status: /** @type {const} */ ('missing') };
      if (session.confirmed !== before) continue;
      if (snapshot.status === 'missing' || snapshot.incarnation !== session.incarnation) {
        return { status: /** @type {const} */ ('missing') };
      }
      const structureChanged = snapshot.structure.revision !== before.structure.revision;
      if (selection && structureChanged) {
        selection = undefined;
        continue;
      }
      const instances = selection ? new Map(before.instances) : snapshot.instances;
      if (selection) for (const id of selection) {
        if (snapshot.instances.has(id)) instances.set(id, snapshot.instances.get(id));
        else instances.delete(id);
      }
      const current = selection ? { ...before, ...snapshot, instances } : snapshot;
      const affected = structureChanged || before.writable !== snapshot.writable ? [...before.instances.keys()]
        : selection ?? [...before.instances.keys()].filter(id => {
          const prior = before.instances.get(id);
          const fresh = current.instances.get(id);
          return prior?.revision !== fresh?.revision || !sameState(prior?.value ?? null, fresh?.value ?? null);
        });
      if (affected.length) {
        // An input may have arrived after the read started. Give it its own
        // draft generation before accepting anything that could refresh its view.
        this.captureAgentDraft(() => {
          if (captureInputs) captureInputs(affected);
          else this.flushPendingWork();
        });
        assertScope();
        if (session.confirmed !== before) continue;
      }
      session.accept(current);
      if (affected.length && session.hasDrafts) void session.flush(false);
      return current;
    }
  }

  /** Return the confirmed structure revision and its normalized working shape. */
  getAgentStructure() {
    const session = this._revisioned;
    return session && !session.lifecycleConflict
      ? { revision: session.confirmed.structure.revision, value: session.projection }
      : null;
  }

  /** Identify a pending local generation without turning it into a Merge intent.
   * @param {string} [instanceId]
   */
  getAgentDraft(instanceId) {
    return instanceId === undefined ? this._revisioned?.structureDraft : this._revisioned?.drafts.get(instanceId);
  }

  /** Collect mounted user input for a separate, noninteractive conditional save.
   * @param {() => void} capture
   */
  captureAgentDraft(capture) {
    const previous = this._capturingAgentDraft;
    this._capturingAgentDraft = true;
    try { capture(); }
    finally { this._capturingAgentDraft = previous; }
  }

  /** Save local input independently before the run captures its CAS base.
   * @param {string} [instanceId]
   */
  async flushAgentDraft(instanceId) {
    if (this.getAgentDraft(instanceId)) await this._revisioned.flush(false);
  }

  /** Save every pending local input, so that confirmed values are the latest ones. */
  async flushAgentDrafts() {
    if (this._revisioned?.hasDrafts) await this._revisioned.flush(false);
  }

  /**
   * Retry receipt lookup or publication through the existing storage notice.
   * @param {import('./storage/storage-adapter.js').CommitRequest} request
   * @param {(receipt: import('./storage/storage-adapter.js').CommitOutcome) => Promise<void>} settled
   * @param {import('./storage/storage-adapter.js').BeforeCommit} beforeCommit
   * @param {import('./storage/storage-adapter.js').CommittedProject} [receipt]
   */
  recoverAgentCommit(request, settled, beforeCommit, receipt) {
    this._agentReceipts.set(request.operationId, { request, settled, beforeCommit, receipt });
    this._reportStorageStatus();
  }

  /** @private */
  async _recoverAgentCommits() {
    for (const [id, pending] of this._agentReceipts) {
      if (pending.recovering) continue;
      pending.recovering = true;
      const { request, settled, beforeCommit } = pending;
      try {
        if (!pending.receipt) {
          const known = await this.readCommitOutcome(request.projectId, request.incarnation, id);
          if (known === undefined) continue;
          const refused = known === null ? beforeCommit() : null;
          const receipt = known ?? (refused ? { status: refused } : await this.commitProject(request, beforeCommit));
          if (receipt.status === 'unconfirmed') continue;
          pending.receipt = receipt;
        }
        await settled(pending.receipt);
        this._agentReceipts.delete(id);
      } catch {
        // A known receipt stays available even if its publication needs a refresh.
      } finally {
        pending.recovering = false;
      }
    }
  }

  /** @param {ProjectMerge|null} merge */
  setProjectMerge(merge) { this._projectMerge = merge; }

  /** @param {string} [projectId] */
  hasProjectConflict(projectId = this._projectId) {
    return this._projectMerge?.hasConflict?.(projectId) === true;
  }

  /** @param {string} projectId */
  resumeMergeWrites(projectId) {
    const session = this._revisioned;
    if (session?.projectId !== projectId) return;
    if (session.hasDrafts) this._scheduleFlush();
    else if (!session.pending && session.failing) {
      session.failing = false;
      this._reportStorageStatus();
    }
  }

  /** @param {string} projectId */
  getProjectMergeBase(projectId) {
    return this._revisioned?.projectId === projectId ? this._revisioned.confirmed : null;
  }

  /** Original project membership for labels of removed local instances. */
  getMergeExportStructure() {
    return this._revisioned?.mergeExportStructure ?? this._revisioned?.projection ?? null;
  }

  /** @param {string} projectId */
  getMergeDraftInstanceIds(projectId) {
    return this._revisioned?.projectId === projectId ? this._revisioned.drafts.keys() : [];
  }

  /** Publish one Store read if the active session has not advanced meanwhile.
   * @param {CurrentProject|null} base
   * @param {import('./storage/storage-adapter.js').RevisionedProject} snapshot
   * @param {string[]} [selection]
   * @param {import('./storage/revisioned-session.js').MergeAcknowledgement[]} [acknowledgements]
   */
  publishMergeSnapshot(base, snapshot, selection, acknowledgements) {
    const session = this._revisioned;
    if (!session || session.confirmed !== base) return false;
    const structureChanged = acknowledgements && session.acknowledgeMergeReceipt(acknowledgements, snapshot);
    if (snapshot.status === 'current' && snapshot.incarnation !== session.incarnation && !session.hasDrafts) {
      this._eventBus.emit('project:before-import');
      this._bindSession(this._newSession(snapshot));
      this._eventBus.emit('project:reopened', { projectId: snapshot.projectId });
    } else if (snapshot.status === 'current' && snapshot.incarnation === session.incarnation && selection) {
      const instances = new Map(base.instances);
      for (const id of selection) {
        if (snapshot.instances.has(id)) instances.set(id, snapshot.instances.get(id));
        else instances.delete(id);
      }
      session.accept({ ...base, ...snapshot, instances });
    } else session.accept(snapshot, undefined, structureChanged);
    return true;
  }

  /** @param {import('./storage/storage-adapter.js').RevisionedProject} snapshot
   * @param {Array<import('./storage/revisioned-session.js').InteractiveIntent|import('./storage/revisioned-session.js').StructureIntent>} intents
   */
  discardMergeIntents(snapshot, intents) {
    const session = this._revisioned;
    if (!session || intents.some(intent => intent.projectId !== session.projectId || intent.incarnation !== session.incarnation)) return false;
    const structureDiscarded = session.discardMergeIntents(intents);
    if (snapshot.status === 'current' && snapshot.incarnation === session.incarnation) {
      session.accept(snapshot, undefined, structureDiscarded);
    }
    else this.publishMergeSnapshot(session.confirmed, snapshot);
    return true;
  }

  /** @returns {string|null} identity of the current revisioned project activation */
  getProjectIncarnation() { return this._revisioned?.incarnation ?? this.getLocalProjectBinding(); }

  /** @param {string} instanceId @returns {import('./storage/storage-adapter.js').RevisionedInstance|null} */
  getConfirmedInstance(instanceId) {
    const session = this._revisioned;
    if (!session || session.lifecycleConflict
        || !instanceModuleIds(session.confirmed.structure.value.phases).has(instanceId)) return null;
    return session.confirmed.instances.get(instanceId) ?? null;
  }

  /** @param {string} projectId @param {string} instanceId */
  getInteractiveIntent(projectId, instanceId) {
    return this._revisioned?.projectId === projectId ? this._revisioned.interactiveIntent(instanceId) : null;
  }

  /** @param {import('./storage/revisioned-session.js').InteractiveIntent} intent */
  _historySession({ projectId, incarnation, instanceId }) {
    const session = this._revisioned;
    return session?.projectId === projectId && session.incarnation === incarnation && !session.lifecycleConflict
      && instanceModuleIds(this._state.phases).has(instanceId)
      ? session : null;
  }

  /** @param {import('./storage/revisioned-session.js').InteractiveIntent} intent
   * @param {import('./storage/revisioned-session.js').HistoryWrite} history
   */
  stageHistoryStep(intent, history) {
    if (!this.getConfirmedInstance(intent.instanceId)) return;
    if (this.hasProjectConflict(intent.projectId)) return;
    return this._historySession(intent)?.stageHistoryStep(intent.instanceId, intent.base, cloneState(intent.local), history);
  }

  /** @param {import('./storage/revisioned-session.js').InteractiveIntent} intent */
  stageLocalHistory(intent) {
    const session = this._historySession(intent);
    if (!session || intent.kind === 'edit' || this.hasProjectConflict(intent.projectId)) return false;
    session.stageLocalHistory(intent.instanceId, intent.base, cloneState(intent.local), intent.kind);
    this._scheduleFlush();
    return true;
  }

  /** @param {import('./storage/revisioned-session.js').InteractiveIntent} intent */
  async resolveHistoryConflict(intent) {
    const session = this._historySession(intent);
    if (!session) return;
    session.rememberHistoryIntent(intent);
    await this._projectMerge?.resolveInteractive(intent);
  }

  /** Settle edits already in the queue before choosing the base for a History step. */
  async flushHistoryInputs() {
    const session = this._revisioned;
    if (session?.hasDrafts || session?.writing) await session.flush(false);
    return session?.failing === true;
  }

  /** @param {string} projectId */
  getStructureIntent(projectId) {
    return this._revisioned?.projectId === projectId ? this._revisioned.structureIntent() : null;
  }

  /** @param {{ projectId: string, incarnation: string, structure: CurrentProject['structure'], writable: boolean,
   *   preserveDraft?: boolean, added?: CurrentProject['instances'], intent?: import('./storage/revisioned-session.js').StructureIntent }} result
   */
  publishRevisionedStructure({ projectId, incarnation, structure, writable, preserveDraft, added, intent }) {
    const session = this._revisioned;
    if (session?.projectId !== projectId || session.incarnation !== incarnation || session.lifecycleConflict) return false;
    session.publishStructure(cloneState(structure), writable, preserveDraft, added, intent);
    return true;
  }

  /** @param {{ projectId: string, incarnation: string, instanceId: string, revision: string, value: object|null,
   *   preserveDraft?: boolean, rebaseViewDraft?: boolean, intent?: import('./storage/revisioned-session.js').InteractiveIntent }} result
   */
  publishRevisionedInstance({ projectId, incarnation, instanceId, revision, value, preserveDraft, rebaseViewDraft, intent }) {
    const session = this._revisioned;
    if (session?.projectId !== projectId || session.incarnation !== incarnation || session.lifecycleConflict
        || !instanceModuleIds(session.confirmed.structure.value.phases).has(instanceId)) return false;
    session.publishInstance(instanceId, { revision, value: cloneState(value) }, { preserveDraft, intent, rebaseViewDraft });
    if (rebaseViewDraft && session.hasDrafts) this._scheduleFlush();
    return true;
  }

  // ─── Default State ──────────────────────────────────────────

  /**
   * Build a fresh project state for the given cycle. Phases include the
   * virtual frame tiles (`data` leading, `extras` trailing); phase-achievement
   * tracks methodology phases only.
   *
   * Unknown `cycleId` falls back to the default cycle (DMAIC) — see
   * {@link getCycle}.
   *
   * @param {string} [cycleId=DEFAULT_CYCLE]
   * @returns {object} default state object
   */
  _defaultState(cycleId = DEFAULT_CYCLE) {
    const cycle = getCycle(cycleId);
    const tileIds = getAllPhaseIds(cycle.id);          // ['data', …, 'extras']
    const methodologyIds = getPhaseIds(cycle.id);      // without data/extras
    const now = new Date().toISOString();
    return {
      version: VERSION,
      settings: {
        language: 'de',
        // null = none chosen: the theme manager follows the system theme
        // until the user picks one (setTheme stores it).
        theme: null,
        chartTitleSize: 15,
        chartLabelSize: 12,
        chartTickSize: 11,
        chartColors: null,
        chartBgColor: null,
        chartShowLegend: true,
        showAlgoLabLinks: true,
        confidenceLevel: 95,
        power: 80,
      },
      phases: Object.fromEntries(tileIds.map(id => [id, []])),
      phaseAchievement: Object.fromEntries(methodologyIds.map(id => [id, 0])),
      phaseAchievementHistory: {},
      chartEdits: {},
      projectMeta: {
        name: 'Neues Projekt',
        cycle: cycle.id,
        created: now,
        modified: now,
      },
      dashboard: {
        layout: null, // null = use default layout from pages/dashboard/default-layout.js
      },
    };
  }

  // ─── Public API ─────────────────────────────────────────────

  /**
   * Read state at dot-path.
   * @param {string} path - e.g. 'settings.language'
   * @returns {any}
   */
  get(path) {
    return path.split('.').reduce((obj, key) => obj?.[key], this._state);
  }

  /**
   * Write state at dot-path, schedules auto-save.
   * @param {string} path - e.g. 'settings.language'
   * @param {any} value
   */
  set(path, value) {
    // Settings are global — always writable. Project data is blocked if completed.
    if (!path.startsWith('settings.') && (this.isCompleted() || this.hasProjectConflict())) return;
    const keys = path.split('.');
    let obj = this._state;
    for (let i = 0; i < keys.length - 1; i++) {
      if (obj[keys[i]] === undefined) obj[keys[i]] = {};
      obj = obj[keys[i]];
    }
    obj[keys[keys.length - 1]] = value;
    const isSetting = path.startsWith('settings.');
    // Settings belong to no project: changing one must not look like an edit
    // of the project to other tabs.
    if (!isSetting) {
      this._state.projectMeta.modified = new Date().toISOString();
      this._revisioned?.stageStructure(this._projectDoc());
    }
    this._scheduleSave();
    if (!isSetting) this._eventBus.emit('data:changed', path);
  }

  /**
   * Chart settings of a module instance from before the chart widgets. New
   * settings live in the module's model; the widget takes an old entry over
   * when the instance is opened for the first time (widgets/chart-mount.js).
   * Until then this is the only place that holds them.
   * @param {string} instanceId
   * @param {string} chartKey - the widget's `legacyEditKey`
   * @returns {object|null} e.g. { title, xLabel, showYLabel }
   */
  getChartEdits(instanceId, chartKey) {
    return this._state.chartEdits?.[instanceId]?.[chartKey] ?? null;
  }

  /**
   * Change one entry of the old chart settings (see getChartEdits); the app only
   * clears entries it has taken over. An empty value ('' / null / undefined) removes the key; empty
   * chart and instance entries are pruned.
   * @param {string} instanceId
   * @param {string} chartKey
   * @param {string} key - an editor key of the chart type (see ChartBase.editorKeys)
   * @param {any} value
   */
  setChartEdit(instanceId, chartKey, key, value) {
    if (this.isCompleted()) return;
    this._state.chartEdits = withChartEdit(this._state.chartEdits, instanceId, chartKey, key, value);
    this._state.projectMeta.modified = new Date().toISOString();
    this._revisioned?.stageStructure(this._projectDoc());
    // Quiet save: 'state:saved' makes analysis modules re-plot, which would
    // close the chart editor the user is typing in.
    this._scheduleSave({ quiet: true });
    this._eventBus.emit('data:changed', 'chartEdits');
  }

  /**
   * Stored chart-editor edits for one chart of a dashboard tile.
   * @param {string} tileId
   * @param {string} chartKey - see ChartManager.forTile
   * @returns {object|null}
   */
  getTileChartEdits(tileId, chartKey) {
    return this._state.dashboard?.chartEdits?.[tileId]?.[chartKey] ?? null;
  }

  /**
   * Store one chart-editor edit of a dashboard tile (see withChartEdit).
   * Saves quietly: 'state:saved' re-renders the tile, which would close the
   * chart editor the user is working in.
   * @param {string} tileId
   * @param {string} chartKey
   * @param {string} key - LABEL_EDIT_KEYS or TILE_EDIT_KEYS
   * @param {any} value
   */
  setTileChartEdit(tileId, chartKey, key, value) {
    if (this.isCompleted()) return;
    const dashboard = this._state.dashboard || { layout: null };
    this._state.dashboard = {
      ...dashboard,
      chartEdits: withChartEdit(dashboard.chartEdits, tileId, chartKey, key, value),
    };
    this._state.projectMeta.modified = new Date().toISOString();
    this._scheduleSave({ quiet: true });
    this._eventBus.emit('data:changed', 'dashboard.chartEdits');
  }

  /**
   * Get state for a specific module instance. Synchronous: reads from
   * the in-memory cache populated by load()/switchProject().
   * @param {string} instanceId
   * @returns {object|null}
   */
  getModuleState(instanceId) {
    const state = this._moduleCache.get(instanceId) ?? null;
    return this._guardCache ? deepFreeze(state) : state;
  }

  /**
   * Test aid: from now on `getModuleState` hands out the cached state
   * deep-frozen, so a reader that writes into it throws at the writing line
   * instead of changing the cache and the pending IndexedDB write. Turned on
   * by the unit tests and the E2E handle (`?e2e=1`), never in production:
   * there the cost is one check per read. The cache stays the only copy (no
   * clone per read); `setModuleState` clones the caller's object as before,
   * so the caller's own object is never frozen.
   * @returns {void}
   */
  guardModuleCache() {
    this._guardCache = true;
  }

  /**
   * Compare this activation's cached module with its committed storage value.
   * Callers with an async write lease can opt in before mutating the model.
   * @param {string} instanceId
   * @param {() => boolean} [authorized] whether the caller still owns its scope
   * @returns {Promise<import('./storage/storage-adapter.js').StoredModuleStatus>}
   */
  async verifyModuleState(instanceId, authorized = () => true) {
    const id = this._projectId;
    const epoch = this._projectEpoch;
    const binding = this.getLocalProjectBinding();
    const cached = this.getModuleState(instanceId);
    const stillCurrent = () => Boolean(id && binding && authorized() && id === this._projectId
      && epoch === this._projectEpoch && this.getModuleState(instanceId) === cached && this.getLocalProjectBinding() === binding);
    if (!stillCurrent()) return 'unavailable';
    if (this._revisioned) {
      const session = this._revisioned;
      try {
        const snapshot = await this.readRevisionedProject(id, { instanceIds: [instanceId] });
        if (!stillCurrent()) return 'unavailable';
        if (snapshot.status === 'missing' || snapshot.incarnation !== binding) return 'stale';
        const stored = snapshot.instances.get(instanceId);
        if (!stored) return 'stale';
        if (sameState(stored.value, cached)) return 'current';
        return session.drafts.get(instanceId)?.base.revision === stored.revision ? 'pending' : 'stale';
      } catch {
        return 'unavailable';
      }
    }
    const status = await this._adapter.checkStoredModuleState?.(id, instanceId, cached, stillCurrent) ?? 'unavailable';
    return status === 'current' && !stillCurrent() ? 'unavailable' : status;
  }

  /**
   * Revision einer Modulinstanz: ein Hash über ihren gespeicherten Inhalt.
   *
   * Gleicher Inhalt ergibt dieselbe Revision. Deshalb macht das Neuschreiben
   * aller Instanzen beim Ansichtswechsel (`workspace._persistAllModuleStates`)
   * nichts „veraltet", und eine zurückgenommene Änderung ergibt wieder die alte
   * Revision. Berechnet bei Bedarf, nicht beim Schreiben: jeder Weg in den
   * Cache (`load`, Fremdänderung, Import, Projektwechsel) ist so abgedeckt,
   * und der Schreibpfad bleibt ohne Zusatzkosten. Leser ist die API
   * (`core/api/api-revisions.js`, Lesen vor Schreiben).
   * @param {string} instanceId
   * @param {string[]} [ignorePaths] Pfade, die nicht zählen (Ansichtsfelder), siehe core/view-fields.js
   * @returns {number|undefined} undefined, solange kein Zustand vorliegt
   */
  getModuleRevision(instanceId, ignorePaths = []) {
    if (!this._moduleCache.has(instanceId)) return undefined;
    return cyrb53(JSON.stringify(stripPaths(this._moduleCache.get(instanceId), ignorePaths)) ?? '');
  }

  /**
   * Revision der Projektstruktur (Instanzliste, Phasenzuordnung): ein Hash
   * über `phases`. Dieselbe Regel wie `getModuleRevision`. Gemerkte
   * Tabellenstände (`tableSnapshots`) gehören nicht zur Struktur.
   * @param {object} [phases] prepared phases for an agent reading
   * @returns {number}
   */
  getStructureRevision(phases = this._state.phases) {
    return cyrb53(JSON.stringify(phases ?? {}, (key, value) => (key === 'tableSnapshots' ? undefined : value)));
  }

  /**
   * List all module instances of the given moduleId across all phases in the
   * active project. Synchronous — reads from the state's `phases` tree.
   * Returns [] if no phases loaded or no instances match.
   *
   * `title` is the instance's user-visible label: the `customName` the
   * workspace writes when a tab is renamed (see workspace.js `_setCustomName`),
   * or '' when it was never renamed — the tab then shows the i18n module name,
   * which is the caller's job to supply. It deliberately does NOT fall back to
   * the instanceId: that surfaced a raw UUID in the flowchart import picker.
   * @param {string} moduleId
   * @returns {Array<{instanceId: string, moduleId: string, title: string}>}
   */
  listInstances(moduleId) {
    const out = [];
    const phases = this.get('phases') || {};
    for (const phaseId of Object.keys(phases)) {
      const items = this.get(`phases.${phaseId}`) || [];
      if (!Array.isArray(items)) continue;
      for (const item of items) {
        if (!item || item.moduleId !== moduleId) continue;
        out.push({
          instanceId: item.instanceId,
          moduleId: item.moduleId,
          title: item.customName || item.title || '',
        });
      }
    }
    return out;
  }

  /**
   * Update state for a specific module instance. Synchronous: writes to
   * the cache and queues an async write-behind to IndexedDB.
   *
   * The incoming state is structured-cloned so the cached snapshot is
   * decoupled from the caller's live object. This preserves the
   * "each read is a fresh snapshot" semantics the old JSON-through-
   * localStorage path gave us for free.
   * @param {string} instanceId
   * @param {object} state
   */
  setModuleState(instanceId, state) {
    if (this._applyingRemote) return;   // do not echo a remote apply back to the adapter
    if (this.isCompleted()) return;
    if (this.hasProjectConflict() && !this._capturingAgentDraft) return;
    let snapshot;
    try {
      snapshot = cloneState(state);
    } catch {
      // A module's toJSON that copies only shallowly leaves Alpine's reactive
      // proxies in the state, and structuredClone throws on proxies. Losing
      // the whole save over that wiped chart-editor reference lines on reload,
      // so unwrap plain objects and arrays first and clone again.
      try {
        snapshot = structuredClone(unwrapProxies(state));
      } catch (err) {
        console.error('[StateManager] structuredClone failed for', instanceId, err);
        return;
      }
    }
    if (this._revisioned) this._revisioned.stageInstance(instanceId, snapshot);
    else {
      this._moduleCache.set(instanceId, snapshot);
      this._adapter.putModule(this._projectId, instanceId, snapshot);
    }
    if (!this._capturingAgentDraft) this._scheduleFlush();
    this._eventBus.emit('data:changed', `module:${instanceId}`);
  }

  /**
   * Copy the chart edits of one instance to another (duplicating an
   * instance). No entry for `toId` when `fromId` has none.
   * @param {string} fromId
   * @param {string} toId
   */
  copyChartEdits(fromId, toId) {
    const edits = this._state.chartEdits?.[fromId];
    if (!edits) return;
    this.set('chartEdits', { ...this._state.chartEdits, [toId]: structuredClone(edits) });
  }

  /**
   * Remove state for a module instance (called on module:removed).
   * @param {string} instanceId
   */
  removeModuleState(instanceId) {
    if (this._applyingRemote) return;   // do not echo a remote apply back to the adapter
    if (this.isCompleted() || this.hasProjectConflict()) return;
    if (this._state.chartEdits?.[instanceId]) {
      const all = { ...this._state.chartEdits };
      delete all[instanceId];
      this.set('chartEdits', all);
    }
    if (this._revisioned) this._revisioned.stageInstance(instanceId, null);
    else {
      this._moduleCache.delete(instanceId);
      this._adapter.removeModule(this._projectId, instanceId);
    }
    this._scheduleFlush();
    this._eventBus.emit('data:changed', `module:${instanceId}:removed`);
  }

  /**
   * Persist top-level state (settings, phases, metadata) to localStorage
   * immediately. Module states are handled separately by the IDB flush
   * loop; this call does not block on them.
   * @param {{ quiet?: boolean }} [options] - quiet: do not emit 'state:saved'
   */
  save({ quiet = false } = {}) {
    if (this._applyingRemote) return;   // do not echo a remote apply back to the adapter
    if (this._starting && !this.supportsRevisionedWrites) { this._scheduleSave({ quiet }); return; }
    this._saveSettings(); // global, shared across projects
    if (this.supportsRevisionedWrites) {
      if (this._revisioned && !this.isCompleted() && !this.hasProjectConflict()) {
        this._revisioned.stageStructure(this._projectDoc());
        this._scheduleFlush();
      }
      if (!quiet) this._eventBus.emit('state:saved');
      return;
    }
    try {
      // Skip per-project save if the active project no longer exists
      // (e.g. right after deleting it and before switching away).
      // A project another tab deleted is a conflict, reported by the adapter.
      if (this._projectId && !this.getProjects().some(pr => pr.id === this._projectId)) {
        this._reportStorageStatus();
        if (!quiet) this._eventBus.emit('state:saved');
        return;
      }

      // Per-project — delegated to the storage adapter.
      this._projectId ??= this._findActiveProject();
      this._adapter.saveProjectMeta(this._projectId, this._projectDoc());

      // Update project name in project list
      this._updateProjectList();

      if (!quiet) this._eventBus.emit('state:saved');
    } catch (err) {
      console.error('[StateManager] Failed to save state:', err);
    }
  }

  /** The active project's top-level state, as the adapter stores it. @private */
  _projectDoc(state = this._state) {
    return {
      projectMeta: state.projectMeta,
      phases: state.phases,
      phaseAchievement: state.phaseAchievement,
      phaseAchievementHistory: state.phaseAchievementHistory || {},
      chartEdits: state.chartEdits || {},
      dashboard: state.dashboard,
      version: state.version,
    };
  }

  /** The active project with its module states, independent of the live state. @private */
  _fullProjectDoc() {
    return { ...copy(this._projectDoc()), moduleStates: Object.fromEntries(this._moduleCache) };
  }

  /** @private */
  _loadBrowserSettings() {
    if (this._settingsFailed) return;
    try {
      const adapterSettings = this._adapter.readBrowserSettings?.();
      const settings = adapterSettings === undefined ? JSON.parse(readItem(`${this._browserPrefix}settings`)) : adapterSettings;
      if (settings) this._state.settings = settings;
    } catch { /* unreadable metadata; keep the settings already in memory */ }
    this._settingsBase = copy(this._state.settings);
  }

  /** @private */
  _saveSettings() {
    const { settings } = this._state;
    let ok = this._adapter.writeBrowserSettings?.(this._settingsBase, settings);
    if (ok === undefined) {
      const key = `${this._browserPrefix}settings`;
      let stored = null;
      try { stored = JSON.parse(readItem(key)); } catch { /* unreadable: replaced */ }
      ok = writeItem(key, JSON.stringify(mergeSettings(this._settingsBase, settings, stored)));
    }
    if (ok) this._settingsBase = copy(settings);
    this._settingsFailed = !ok;
    this._reportStorageStatus();
  }

  // ─── When saving does not work ──────────────────────────────

  /**
   * @returns {{ unsaved: boolean, conflict: null|'changed'|'deleted', restorable: boolean }}
   *   unsaved: the browser does not store changes; conflict: another tab
   *   changed or deleted the open project, this tab no longer writes it;
   *   restorable: the open project lacks its stored module states, and a
   *   reload would show them
   */
  getStorageStatus() {
    const { failing, conflict, restorable = false } = this._adapter.getStatus?.(this._projectId) ?? { failing: false, conflict: null };
    const revisionedConflict = this._revisioned?.conflict
      ?? (this.hasProjectConflict() ? 'changed' : null);
    return {
      unsaved: failing || this._agentReceipts.size > 0 || this._settingsFailed || this._revisionedReadFailed || this._revisioned?.failing === true
        || [...this._heldSessions.values()].some(session => session.failing),
      conflict: revisionedConflict ?? conflict, restorable,
    };
  }

  /** Emit `storage:status` on a change and keep retrying while saving fails. @private */
  _reportStorageStatus() {
    const status = this.getStorageStatus();
    if (status.unsaved && !this._retryTimer) {
      this._retryTimer = setTimeout(() => {
        this._retryTimer = null;
        this.retrySaving();
      }, RETRY_DELAY);
      /** @type {any} */ (this._retryTimer).unref?.(); // node: do not keep the test run alive
    }
    const last = this._storageStatus;
    if (status.unsaved === last.unsaved && status.conflict === last.conflict && status.restorable === last.restorable) return;
    this._storageStatus = status;
    this._eventBus.emit('storage:status', status);
  }

  /**
   * Write everything again that could not be stored.
   * @returns {Promise<void>}
   */
  async retrySaving() {
    this.save({ quiet: true });
    await this._adapter.retry?.();
    if (this.supportsRevisionedWrites) {
      if (this._revisionedReadFailed || this._projectMerge && this._revisioned?.failing) {
        if (this._revisioned) await this._onRemoteChange();
        else {
          await this.load();
          if (this._revisioned) this._eventBus.emit('project:reopened', { projectId: this._projectId });
        }
      }
      await this.flushNow();
      await this._recoverAgentCommits();
    }
    this._reportStorageStatus(); // still failing: arm the next attempt
  }

  /** @returns {boolean} whether closing the page now would lose edits */
  hasUnsavedEdits() {
    const { unsaved, conflict } = this.getStorageStatus();
    const reloading = this._reloading;
    this._reloading = false; // the user may cancel the reload
    if (this._adapter.hasHeldEdits?.() || this._heldSessions.size || this.hasProjectConflict()) return true;
    if (this._revisioned && !reloading
        && (this._revisioned.hasUnsubmittedEdits || this._revisioned.hasDrafts && (unsaved || conflict))) return true;
    if (reloading || !(unsaved || conflict)) return false;
    this.flushPendingWork();
    return this._adapter.hasEdits?.(this._projectId, this._projectDoc()) ?? false;
  }

  /**
   * Another tab saved the open project: overwrite that with this tab's state.
   * @returns {Promise<void>} rejects when it could not be stored; nothing
   *   changed then. Code `partlyLoaded`: this tab lacks module states that are
   *   stored, so its version must not replace them
   */
  keepThisVersion() {
    if (this.supportsRevisionedWrites) return Promise.resolve();
    const id = this._projectId;
    return this._enqueue(async () => {
      // Left in the meantime: its edits are held, and opening it asks again.
      if (this._projectId === id && this.getStorageStatus().conflict) await this._keepThisVersion();
    });
  }

  /** @private */
  async _keepThisVersion() {
    await this._withinLimit(this._adapter.retry?.()); // may find that nothing stored is missing
    if (this._adapter.isPartlyLoaded?.(this._projectId)) {
      throw Object.assign(new Error('Project only partly loaded'), { code: 'partlyLoaded' });
    }
    this.flushPendingWork();
    const { name, created, modified, cycle } = this._state.projectMeta;
    const entry = { id: this._projectId, name, created, modified, cycle: cycle || DEFAULT_CYCLE, status: this._knownStatus };
    try {
      await this._adapter.replaceProjects([{
        id: this._projectId, doc: this._fullProjectDoc(), entry, renewLocalBinding: true,
      }]);
    } finally {
      // What was edited while writing.
      this._scheduleSave({ quiet: true });
      this._scheduleFlush();
    }
  }

  /**
   * Make the open project the one a page reload opens (the active project is
   * shared by all tabs). Its edits in this tab are given up: the next
   * `hasUnsavedEdits()` (the question on closing) ignores them.
   */
  prepareReload() {
    this._reloading = true;
    this._adapter.setActiveProjectId(this._projectId);
  }

  /**
   * Load state from browser storage for the active project.
   * Top-level state is read from localStorage; module states are
   * bulk-loaded from IndexedDB into the in-memory cache.
   */
  load() {
    this._starting = !this._projectId;
    return this._enqueue(async () => {
      if (this.supportsRevisionedWrites) {
        this._loadBrowserSettings();
        try {
          await this._adapter.readyRevisionedRegistry();
          this._loadBrowserSettings();
        } catch {
          this._revisionedReadFailed = true;
          this._reportStorageStatus();
          return;
        }
      }
      const id = this._findActiveProject();
      if (this._revisioned && this._revisioned.projectId === id) { await this._invalidateRevisioned(); return; }
      await this._open(id, () => { if (this._revisioned) this._leaveFor(id); });
    });
  }

  /**
   * Open a project: read it completely, then change id, state and modules in
   * one step. Saving or editing until then concerns the project open so far,
   * which the screen still shows. So nothing may wait after that step.
   * @param {string} projectId
   * @param {() => void} leave runs right before the change, must not wait
   * @private
   */
  async _open(projectId, leave) {
    if (this.supportsRevisionedWrites) return this._openRevisioned(projectId, leave);
    let loaded = null;
    let adopted = null;
    try {
      // Per-project doc (top-level state + module states) via the adapter.
      // Altstände tragen noch die Projektschlüssel `models`/`optimizations`:
      // sie ziehen in ihre Besitzer-Instanzen (Regel D5), bevor der Zustand
      // übernommen wird.
      loaded = await this._adapter.loadProjectDoc(projectId);
      if (loaded && hasLegacyProjectModels(loaded)) adopted = this._adoptModels(loaded);
      if (adopted) await this._persistAdoptedModels(projectId, adopted);
    } catch (err) {
      console.error('[StateManager] Failed to load state:', err);
    }

    leave();
    this._projectEpoch++;
    this._projectId = projectId;
    this._starting = false;
    try {
      // Global settings — stay inline in localStorage (not via the adapter).
      // Those that could not be stored exist only here.
      const settings = this._settingsFailed ? null : readItem(`${this._browserPrefix}settings`);
      if (settings) this._state.settings = JSON.parse(settings);
      if (!this._settingsFailed) this._settingsBase = copy(this._state.settings);

      const doc = adopted ? adopted.doc : loaded;
      if (doc) {
        const meta = doc.projectMeta || {};
        // Legacy 0.2 data has no cycle field — assume DMAIC. The full
        // 0.2→0.3 migration in migrations.js applies the same rule for
        // imported exports; this branch covers in-place LS data.
        if (meta && Object.keys(meta).length > 0) {
          if (!meta.cycle) meta.cycle = DEFAULT_CYCLE;
          this._state.projectMeta = meta;
        }
        if (doc.phases && Object.keys(doc.phases).length > 0) this._state.phases = doc.phases;
        if (doc.phaseAchievement && Object.keys(doc.phaseAchievement).length > 0) this._state.phaseAchievement = doc.phaseAchievement;
        if (doc.phaseAchievementHistory) this._state.phaseAchievementHistory = doc.phaseAchievementHistory;
        if (doc.chartEdits) this._state.chartEdits = doc.chartEdits;
        if (doc.dashboard) this._state.dashboard = doc.dashboard;
        if (doc.version) this._state.version = doc.version;

        // Module states for the active project → cache.
        this._moduleCache = new Map(Object.entries(doc.moduleStates || {}));
      } else {
        this._moduleCache.clear();
      }
      this._knownStatus = this.getProjects().find((p) => p.id === this._projectId)?.status ?? 'active';
      this._adapter.markLoaded?.(this._projectId, this._projectDoc());
    } catch (err) {
      console.error('[StateManager] Failed to load state:', err);
    }
    this._reportStorageStatus();

    // Live remote sync: the adapter notifies us when a co-author writes.
    if (this._unsub) this._unsub();
    this._applyingRemote = false;
    this._unsub = this._adapter.subscribe(() => this._onRemoteChange());
  }

  /** @private @param {ProjectStructure} structure @returns {ProjectStructure} */
  _normalizeStructure(structure) {
    const meta = /** @type {{cycle?: string}} */ (structure.projectMeta);
    const defaults = this._defaultState(meta?.cycle ?? DEFAULT_CYCLE);
    return this._projectDoc({
      ...defaults, ...cloneState(structure),
      projectMeta: { ...defaults.projectMeta, ...meta },
      phases: { ...defaults.phases, ...structure.phases },
      phaseAchievement: { ...defaults.phaseAchievement, ...structure.phaseAchievement },
      dashboard: structure.dashboard ?? defaults.dashboard,
    });
  }

  /** @private @param {CurrentProject} snapshot */
  _newSession(snapshot) {
    const active = new RevisionedSession(snapshot, this._adapter, {
      viewKeys: moduleId => {
        if (!this._moduleRegistry?.get(moduleId)) return [];
        const loaded = this._moduleRegistry.getLoaded(moduleId);
        return loaded ? Object.keys(loaded.Model?.schema?.view ?? {}) : undefined;
      },
      loadViewKeys: async moduleId => { await this._moduleRegistry.loadModule(moduleId); },
      normalize: structure => this._normalizeStructure(structure),
      publish: (session, metaChanged, instanceIds) => this._projectPublication(session, metaChanged, instanceIds),
      confirmed: (session, revisions) => {
        if (session === this._revisioned) this._eventBus.emit('state:instances-confirmed', revisions);
      },
      status: () => this._reportStorageStatus(),
      merge: () => this._revisioned === active ? this._projectMerge : null,
      blocked: () => this.hasProjectConflict(active.projectId),
      captureInputs: () => {
        if (this._revisioned === active && this._projectMerge) {
          this.captureAgentDraft(() => this.flushPendingWork());
        }
      },
    });
    return active;
  }

  /** @private @param {RevisionedSession} session @param {boolean} metaChanged @param {string[]} instanceIds */
  _projectPublication(session, metaChanged, instanceIds) {
    this._adapter.bindRevisionedProject(session.confirmed);
    if (session !== this._revisioned) return;
    if (metaChanged) Object.assign(this._state, cloneState(session.structureDraft?.local ?? session.projection));
    const status = session.confirmed.writable ? 'active' : 'completed';
    if (this._knownStatus !== status) {
      this._knownStatus = status;
      this._eventBus.emit('project:status-changed', { projectId: session.projectId, status });
    }
    if (!instanceIds.length && !metaChanged) return;
    this._applyingRemote = true;
    try {
      this._eventBus.emit('state:remote-changed', { instanceIds, metaChanged });
    } finally {
      this._applyingRemote = false;
    }
  }

  /** @private @param {RevisionedSession} session */
  _bindSession(session) {
    this._projectId = session.projectId;
    this._projectEpoch++;
    this._revisioned = session;
    this._adapter.bindRevisionedProject(session.confirmed);
    Object.assign(this._state, cloneState(session.structureDraft?.local ?? session.projection));
    this._moduleCache = session.cache;
    this._knownStatus = session.confirmed.writable ? 'active' : 'completed';
    this._starting = false;
  }

  /** @private @param {string} projectId @param {() => void} leave */
  async _openRevisioned(projectId, leave) {
    let snapshot;
    try {
      snapshot = await this.readRevisionedProject(projectId);
    } catch {
      this._revisionedReadFailed = true;
      this._reportStorageStatus();
      return;
    }
    const held = this._heldSessions.get(projectId);
    if (!held && snapshot.status === 'missing') {
      this._revisionedReadFailed = true;
      this._reportStorageStatus();
      return;
    }
    const session = held ?? (snapshot.status === 'current' ? this._newSession(snapshot) : null);
    this._revisionedReadFailed = false;
    leave();
    this._heldSessions.delete(projectId);
    this._bindSession(session);
    if (held && !this._projectMerge) held.accept(snapshot);
    this._loadBrowserSettings();
    this._reportStorageStatus();
    this._unsub?.();
    this._unsub = this._adapter.subscribe(notice => this._onRemoteChange(notice));
    if (this._projectMerge) {
      this._eventBus.emit('project:active-changed', { projectId });
      await this._invalidateRevisioned();
    }
  }

  /** @private @param {StoreNotice} [notice] */
  async _invalidateRevisioned(notice) {
    const session = this._revisioned;
    if (!session) return;
    const projectId = session.projectId;
    if (notice && notice.projectId !== projectId) return;
    const change = notice ?? { projectId, structureChanged: true };
    try {
      if (this._projectMerge) {
        await this._projectMerge.onStoreChange(change);
        this._revisionedReadFailed = false;
        return;
      }
      this.flushPendingWork();
      const before = session.confirmed;
      const snapshot = await this.readRevisionedProject(projectId);
      this._revisionedReadFailed = false;
      if (this._revisioned !== session) return;
      if (session.confirmed !== before) {
        // A local publication may have completed while the read was pending.
        // Confirm again on the current incarnation before publishing.
        queueMicrotask(() => this._onRemoteChange(change));
        return;
      }
      if (snapshot.status === 'current' && snapshot.incarnation !== session.incarnation && !session.hasDrafts) {
        this._eventBus.emit('project:before-import');
        this._bindSession(this._newSession(snapshot));
        this._eventBus.emit('project:reopened', { projectId });
      } else {
        session.accept(snapshot);
      }
    } catch {
      this._revisionedReadFailed = true;
    } finally {
      this._reportStorageStatus();
    }
  }

  // ─── Remote Sync ────────────────────────────────────────────

  /**
   * Called by the adapter when the backing store changed remotely.
   * Reloads the ProjectDoc (the adapter has already merged the remote update),
   * diffs it against local cache/state, applies in place under the guard,
   * and emits `state:remote-changed`.
   * @private
   */
  _onRemoteChange(notice = undefined) {
    return this._enqueue(() => this.supportsRevisionedWrites ? this._invalidateRevisioned(notice) : this._applyRemoteChange());
  }

  /** @private */
  async _applyRemoteChange() {
    if (this._applyingRemote) return;      // reentrancy guard
    this._applyingRemote = true;
    try {
      const loaded = await this._adapter.loadProjectDoc(this._projectId);
      if (!loaded) return;
      // Ein Altclient eines Mitautors schreibt noch die Projektschlüssel:
      // dieselbe Übernahme, ohne Zurückschreiben (_applyingRemote).
      const doc = hasLegacyProjectModels(loaded) ? this._adoptModels(loaded).doc : loaded;
      const { instanceIds, metaChanged } = this._diffRemote(doc);
      if (metaChanged) {
        this._state.projectMeta = doc.projectMeta;
        this._state.phases = doc.phases;
        this._state.phaseAchievement = doc.phaseAchievement;
        this._state.phaseAchievementHistory = doc.phaseAchievementHistory;
        this._state.chartEdits = doc.chartEdits || {};
        this._state.dashboard = doc.dashboard;
        this._state.version = doc.version;
      }
      this._moduleCache = new Map(Object.entries(doc.moduleStates || {}));
      this._eventBus.emit('state:remote-changed', { instanceIds, metaChanged });
    } finally {
      queueMicrotask(() => { this._applyingRemote = false; });
    }
  }

  /**
   * Compute which module instanceIds changed vs. the current cache and whether
   * any meta/phases field changed vs. current state.
   * @param {object} doc - the newly loaded ProjectDoc
   * @returns {{ instanceIds: string[], metaChanged: boolean }}
   * @private
   */
  _diffRemote(doc) {
    const next = doc.moduleStates || {};
    const changed = new Set();
    for (const id of Object.keys(next)) {
      const before = this._moduleCache.get(id);
      if (JSON.stringify(before) !== JSON.stringify(next[id])) changed.add(id);
    }
    for (const id of this._moduleCache.keys()) if (!(id in next)) changed.add(id);

    const metaFields = ['projectMeta', 'phases', 'phaseAchievement', 'phaseAchievementHistory',
      'chartEdits', 'dashboard', 'version'];
    let metaChanged = false;
    for (const f of metaFields) {
      if (JSON.stringify(this._state[f]) !== JSON.stringify(doc[f])) { metaChanged = true; break; }
    }
    return { instanceIds: [...changed], metaChanged };
  }

  // ─── Projektmodelle (Regel D5) ───────────────────────────────

  /**
   * Zieht die Altschlüssel `models`/`optimizations`/`experiments` eines
   * Projektdokuments in ihre Besitzer-Instanzen (`core/project-models.js`).
   * @param {object} doc Projektdokument mit mindestens einem Altschlüssel
   * @returns {import('./project-models.js').AdoptResult}
   * @private
   */
  _adoptModels(doc) {
    const cycle = /** @type {any} */ (doc).projectMeta?.cycle;
    return adoptProjectModels(doc, { phaseFor: (moduleId) => this._phaseFor(moduleId, cycle) });
  }

  /**
   * Die Vorgabephase eines Moduls im Zyklus (Manifest), sonst die erste
   * Methodenphase. Für Waisen-Modelle ohne verweisende Optimierung.
   * @param {string} moduleId
   * @param {string} [cycleId]
   * @returns {string|null}
   * @private
   */
  _phaseFor(moduleId, cycleId) {
    const cycle = cycleId || this._state?.projectMeta?.cycle || DEFAULT_CYCLE;
    const def = this._moduleRegistry?.get(moduleId);
    return def?.cycles?.[cycle]?.phase ?? getPhaseIds(cycle)[0] ?? null;
  }

  /**
   * Schreibt das Ergebnis der Übernahme beim Laden fort: erst die geänderten
   * Modulzustände in IndexedDB, danach die Projektdaten ohne die
   * Altschlüssel (der Adapter löscht sie). In dieser Reihenfolge bleibt bei
   * einem Abbruch dazwischen der Altstand erhalten, und der nächste Lauf ist
   * idempotent; umgekehrt ginge ein Modell verloren.
   * @param {string} projectId
   * @param {import('./project-models.js').AdoptResult} adopted
   * @returns {Promise<void>}
   * @private
   */
  async _persistAdoptedModels(projectId, adopted) {
    const states = /** @type {any} */ (adopted.doc).moduleStates || {};
    for (const id of adopted.changed) this._adapter.putModule(projectId, id, states[id]);
    await this._withinLimit(this._adapter.flush());
    this._adapter.saveProjectMeta(projectId, this._projectDoc(adopted.doc));
  }

  // ─── Multi-Project API ────────────────────────────────────────

  /**
   * Get the active project ID.
   * @returns {string}
   */
  getActiveProjectId() {
    return this._projectId;
  }

  /**
   * Read a browser-local identity for the open project. It is not export data
   * and changes when the project's contents are replaced under the same ID.
   * @returns {string|null}
   */
  getLocalProjectBinding() {
    return this._projectId ? this._adapter.readLocalProjectBinding?.(this._projectId) ?? null : null;
  }

  /**
   * Resolve a browser-only metadata slot cleaned up with the current project.
   * The slot is not part of project imports or exports.
   * @param {string} name
   * @returns {string|null}
   */
  getLocalProjectMetadataKey(name) {
    return this._projectId ? this._adapter.localProjectMetadataKey?.(this._projectId, name) ?? null : null;
  }

  /**
   * Generation of the open project data, including replacements under the same id.
   * @returns {number}
   */
  getProjectEpoch() {
    return this._projectEpoch;
  }

  /**
   * Get list of all projects.
   * @returns {{ id: string, name: string, created: string, modified: string }[]}
   */
  getProjects() {
    return this._adapter.listProjects();
  }

  /**
   * Create a new project and switch to it. The cycle determines the phase
   * structure of the new project (see {@link _defaultState}). Unknown
   * cycle ids fall back to the default cycle.
   * @param {string} [name]
   * @param {string} [cycleId=DEFAULT_CYCLE]
   * @returns {string} new project ID
   */
  createProject(name, cycleId = DEFAULT_CYCLE) {
    return this._adapter.createProject(name, cycleId);
  }

  /**
   * Cycle id of the given project. Falls back to the default cycle when the
   * project entry has no cycle (legacy 0.2 data) or the project is unknown.
   * @param {string} [projectId] - defaults to the active project
   * @returns {string}
   */
  getProjectCycle(projectId = this._projectId) {
    if (projectId === this._projectId) {
      return this._state?.projectMeta?.cycle || DEFAULT_CYCLE;
    }
    const proj = this.getProjects().find(p => p.id === projectId);
    return proj?.cycle || DEFAULT_CYCLE;
  }

  /**
   * Inject the module registry. Required for `switchCycle` to look up each
   * module's per-cycle phase mapping. Called once during app bootstrap.
   * @param {import('./module-registry.js').ModuleRegistry} reg
   */
  setModuleRegistry(reg) {
    this._moduleRegistry = reg;
  }

  /**
   * Switch the active project to a different cycle in-place. Re-homes every
   * module instance to the matching phase in the new cycle (or to the first
   * methodology phase if no mapping exists), preserves ZEG values for phases
   * that exist in both cycles, drops them otherwise. Modules in `data` stay
   * put; modules in `extras` move to the first methodology phase. See Plan
   * §3.3a for the full migration rules.
   *
   * Caller is responsible for confirming with the user (modal) and for
   * triggering the UI reload after the call returns.
   *
   * @param {string} cycleId - target cycle id
   * @returns {boolean} true if a switch happened
   */
  switchCycle(cycleId) {
    if (this.isCompleted() || this.hasProjectConflict()) return false;
    const newCycleId = getCycle(cycleId).id;
    const oldCycleId = this._state.projectMeta?.cycle || DEFAULT_CYCLE;
    if (newCycleId === oldCycleId) return false;

    const oldMethodPhases = getPhaseIds(oldCycleId);
    const newMethodPhases = getPhaseIds(newCycleId);
    const newPhaseSet = new Set(newMethodPhases);
    const firstMethodPhase = newMethodPhases[0];

    // ─── Re-home module instances ─────────────────────────────
    const oldPhases = this._state.phases || {};
    const newPhasesObj = Object.fromEntries(
      getAllPhaseIds(newCycleId).map(p => [p, []])
    );
    // Data tile is cycle-independent → preserved as-is.
    newPhasesObj.data = [...(oldPhases.data || [])];

    const moveItem = (item, targetPhase) => {
      newPhasesObj[targetPhase] ??= [];
      newPhasesObj[targetPhase].push(item);
    };

    // Methodology phases of the old cycle: re-home by mapping.
    for (const oldPhase of oldMethodPhases) {
      for (const item of (oldPhases[oldPhase] || [])) {
        const def = this._moduleRegistry?.get(item.moduleId);
        const target = def?.cycles?.[newCycleId]?.phase ?? firstMethodPhase;
        moveItem(item, newPhaseSet.has(target) ? target : firstMethodPhase);
      }
    }
    // Old extras: move into first methodology phase (Plan §3.3a step 2).
    for (const item of (oldPhases.extras || [])) {
      moveItem(item, firstMethodPhase);
    }

    this._state.phases = newPhasesObj;

    // ─── Rebuild phaseAchievement ─────────────────────────────
    const oldAchievement = this._state.phaseAchievement || {};
    const newAchievement = {};
    for (const p of newMethodPhases) {
      newAchievement[p] = oldAchievement[p] ?? 0;
    }
    this._state.phaseAchievement = newAchievement;

    // Drop achievement history for phases that no longer exist.
    const history = this._state.phaseAchievementHistory;
    if (history) {
      for (const p of oldMethodPhases) {
        if (!newPhaseSet.has(p)) delete history[p];
      }
    }

    // ─── Persist + sync registry ──────────────────────────────
    this._state.projectMeta.cycle = newCycleId;
    this._state.projectMeta.modified = new Date().toISOString();
    this._moduleRegistry?.setActiveCycle(newCycleId);
    this.save();
    this._eventBus.emit('cycle:changed', { from: oldCycleId, to: newCycleId });
    return true;
  }

  /**
   * Delete a project and all its data (localStorage + IndexedDB).
   * Cannot delete the last remaining project.
   * @param {string} projectId
   * @returns {Promise<boolean>} true if deleted
   */
  deleteProject(projectId) { return this._enqueue(() => this._deleteProject(projectId)); }

  /** @private */
  async _deleteProject(projectId) {
    if (this.hasProjectConflict(projectId)) return false;
    const projects = this.getProjects();
    if (!projects.some(p => p.id === projectId)) return false;
    // One stored project must remain. Those another tab deleted are only listed.
    const isStored = (p) => this._adapter.getStatus?.(p.id).conflict !== 'deleted';
    if (!projects.some((p) => p.id !== projectId && isStored(p))) return false;

    // If deleting the active project, drop any cached state and cancel the
    // pending flush so a follow-up save/flush cannot resurrect zombie
    // entries. The adapter drains its own pending queue in deleteProject().
    if (this.supportsRevisionedWrites) {
      const session = this._revisioned?.projectId === projectId ? this._revisioned : this._heldSessions.get(projectId);
      await this._withinLimit(session?.writing ?? Promise.resolve());
      await this._adapter.deleteProject(projectId);
      this._heldSessions.delete(projectId);
      if (session && this._revisioned === session) {
        this._revisioned = null;
        this._moduleCache = new Map();
        this._projectEpoch++;
      }
      this._eventBus.emit('project:deleted', { projectId });
      return true;
    }
    if (projectId === this._projectId) {
      this._moduleCache.clear();
      if (this._flushTimer) { clearTimeout(this._flushTimer); this._flushTimer = null; }
    }

    // Adapter removes per-project storage (localStorage + IDB) and the
    // registry entry, and drains its pending writes for this project.
    await this._withinLimit(this._adapter.deleteProject(projectId));
    this._eventBus.emit('project:deleted', { projectId });
    return true;
  }

  /**
   * Move a project from one index to another in the list.
   * @param {number} fromIdx
   * @param {number} toIdx
   */
  reorderProjects(fromIdx, toIdx) {
    return this._adapter.reorderProjects(fromIdx, toIdx);
  }

  /**
   * Check if the active project is completed (read-only).
   * @returns {boolean}
   */
  isCompleted() {
    if (this.supportsRevisionedWrites) return this._revisioned?.confirmed.writable !== true;
    // Otherwise completing the project in another tab would swallow edits here.
    if (this._storageStatus.conflict) return this._knownStatus === 'completed';
    const projects = this.getProjects();
    const p = projects.find(pr => pr.id === this._projectId);
    return p?.status === 'completed';
  }

  /**
   * Set the status of a project ('active' or 'completed').
   * @param {string} projectId
   * @param {string} status - 'active' | 'completed'
   */
  setProjectStatus(projectId, status) {
    if (this.hasProjectConflict(projectId)) return Promise.resolve();
    if (this.supportsRevisionedWrites) {
      return this._enqueue(async () => {
        if (projectId === this._projectId) this.flushPendingWork();
        await this._withinLimit(this.flushNow());
        const session = this._revisioned?.projectId === projectId ? this._revisioned : this._heldSessions.get(projectId);
        if (session?.hasDrafts) return;
        try {
          await this._adapter.setProjectStatus(projectId, status);
          if (session && this._revisioned === session) await this._invalidateRevisioned({ projectId, structureChanged: true });
          else this._eventBus.emit('project:status-changed', { projectId, status });
        } catch {
          this._reportStorageStatus();
        }
      });
    }
    // Edits still waiting in a module's debounce would be dropped once the project is closed.
    if (projectId === this._projectId && status === 'completed') this.flushPendingWork();
    const out = this._adapter.setProjectStatus(projectId, status);
    if (projectId === this._projectId) this._knownStatus = status;
    // Wer seinen Nur-Lese-Zustand führt (Arbeitsblatt-Raster), braucht ein
    // Ereignis: `isCompleted()` allein meldet keine Änderung.
    this._eventBus.emit('project:status-changed', { projectId, status });
    return out;
  }

  /**
   * Export ALL projects as a single JSON string.
   * Inactive projects are read from IndexedDB.
   * @returns {Promise<string>}
   */
  async exportAllJSON() {
    // Capture any unsaved live edits in the active project before reading.
    // After flushNow(), the active project's module states are in IDB, so
    // the adapter's loadProjectDoc returns them for every project uniformly.
    this._eventBus.emit('project:before-export');
    // Die Haken `redact` (core/redact.js) vor dem Lesen laden.
    await this._moduleRegistry?.loadRedactors?.();
    return this._enqueue(() => this._exportAllJSON());
  }

  /** @private */
  async _exportAllJSON() {
    await this._withinLimit(this.flushNow());
    // The export reads the top-level state back from the adapter, not from
    // memory — a change still waiting in the save debounce would be missing.
    this.saveNow();

    const projects = [...this.getProjects()];
    const allData = {
      appVersion: VERSION,
      exportedAt: new Date().toISOString(),
      settings: this._state.settings,
      projects: [],
    };

    const drafts = new Map(this._heldSessions);
    const draftDocs = new Set();
    if (this._revisioned && (this._revisioned.hasDrafts || this.hasProjectConflict())) {
      drafts.set(this._projectId, this._revisioned);
    }
    for (const [id, session] of drafts) if (!projects.some(project => project.id === id)) {
      projects.push({ id, ...session.projection.projectMeta, status: session.confirmed.writable ? 'active' : 'completed' });
    }
    const docs = await this._adapter.exportProjectDocs(projects.map(p => p.id),
      this.supportsRevisionedWrites ? undefined : { id: this._projectId, doc: this._fullProjectDoc() });
    for (const [id, session] of drafts) {
      const conflict = this._projectMerge?.getConflict?.(id);
      const structureConflict = conflict?.entries.get('structure')?.intent;
      const structure = structureConflict && !('instanceId' in structureConflict) ? structureConflict : null;
      const original = session.mergeExportStructure ?? structure?.base.value;
      const local = session.structureDraft?.local ?? structure?.local ?? original ?? session.projection;
      const phases = { ...local.phases };
      const members = instanceModuleIds(phases);
      const moduleStates = new Map(session.cache);
      const edits = new Map();
      for (const entry of conflict?.entries.values() ?? []) {
        const { intent } = entry;
        if ('instanceId' in intent) edits.set(intent.instanceId, intent.local);
      }
      // A newer draft may have arrived after the visible comparison.
      for (const [instanceId, pending] of session.drafts) {
        edits.set(instanceId, pending.resolution ? pending.resolution.local : pending.local);
      }
      for (const [instanceId, value] of edits) {
        if (value === null) moduleStates.delete(instanceId);
        else moduleStates.set(instanceId, value);
      }
      // A newer local structure draft can coexist with an earlier removal
      // conflict. Keep the removed edited member importable in that version.
      for (const [phase, items] of Object.entries(original?.phases ?? {})) {
        const removedEdits = items.filter(item => edits.has(item.instanceId)
          && moduleStates.has(item.instanceId) && !members.has(item.instanceId));
        if (removedEdits.length) phases[phase] = [...phases[phase] ?? [], ...removedEdits];
      }
      const draft = { id, ...local, phases, moduleStates: Object.fromEntries(moduleStates) };
      const unavailable = docs.findIndex(doc => doc.id === id && doc.incomplete);
      const version = unavailable >= 0 ? { ...draft, incomplete: true } : draft;
      if (unavailable >= 0) docs.splice(unavailable, 1, version);
      else docs.push(version);
      if (this.hasProjectConflict(id)) draftDocs.add(version);
    }
    this._exportIncomplete = docs.some((d) => d.incomplete);

    // Usually one document per project; two when this tab's version and the
    // stored one could not be merged.
    const versions = projects.flatMap((proj) => {
      const own = docs.filter((d) => d.id === proj.id);
      return (own.length ? own : [{}]).map((stored, i) => ({ proj, stored, i }));
    });
    for (const { proj, stored, i } of versions) {
      // Ein nie geöffnetes Projekt trägt noch die Altschlüssel der Modelle:
      // sie ziehen hier wie beim Laden in ihre Besitzer.
      const doc = hasLegacyProjectModels(stored) ? this._adoptModels(stored).doc : stored;
      const meta = doc.projectMeta && Object.keys(doc.projectMeta).length > 0
        ? doc.projectMeta
        : { name: proj.name };

      // A detached draft is an independent import even when the saved project
      // has disappeared or been replaced under the same ID.
      const copyDraft = draftDocs.has(stored);
      allData.projects.push({
        id: i || copyDraft ? genId() : proj.id,
        status: proj.status || 'active',
        projectMeta: i || copyDraft ? { ...meta, name: `${meta.name} (${Math.max(2, i + 1)})` } : meta,
        phases: doc.phases || {},
        phaseAchievement: doc.phaseAchievement || {},
        phaseAchievementHistory: doc.phaseAchievementHistory || {},
        chartEdits: doc.chartEdits || {},
        dashboard: doc.dashboard ?? null,
        version: doc.version || VERSION,
        moduleStates: this._redactStates(doc.moduleStates, doc.phases),
      });
    }

    return JSON.stringify(allData, null, 2);
  }

  /**
   * @returns {boolean} whether the last export lacks module states that are
   *   stored but could not be read
   */
  isExportIncomplete() { return this._exportIncomplete; }

  /**
   * @returns {boolean} whether a stored version of the open project exists that
   *   this tab's version does not contain; only exportAllJSON() holds both
   */
  hasSecondVersion() {
    return this.getStorageStatus().conflict === 'changed' || Boolean(this._adapter.isPartlyLoaded?.(this._projectId));
  }

  /**
   * Import a multi-project export (see import-file.js for what is accepted).
   * Every entry becomes a new project. All or nothing: if anything is wrong or
   * cannot be stored, settings and projects stay as they were.
   * @param {string} jsonString
   * @returns {Promise<void>}
   * @throws {ImportError}
   */
  async importAllJSON(jsonString) {
    const prepared = readImportFile(jsonString);
    if (!prepared.multi) throw new ImportError('notExport');
    await this.importPrepared(prepared);
  }

  /**
   * Check a multi-project export without importing it.
   * @param {string} jsonString
   * @throws {ImportError}
   */
  checkAllJSON(jsonString) {
    const { data, multi } = readImportFile(jsonString);
    if (!multi) throw new ImportError('notExport');
    this._allImportItems(data);
  }

  /** @private @param {any} data */
  _allImportItems(data) {
    const items = data.projects.map((raw) => {
      const id = genId();
      const proj = this._adoptImport(raw);
      const now = new Date().toISOString();
      return {
        id,
        // Does NOT activate the project or stamp its own timestamps.
        doc: {
          projectMeta: proj.projectMeta,
          phases: proj.phases || {},
          phaseAchievement: proj.phaseAchievement || {},
          phaseAchievementHistory: proj.phaseAchievementHistory || {},
          chartEdits: proj.chartEdits || {},
          dashboard: proj.dashboard ?? null,
          version: proj.version || VERSION,
          moduleStates: proj.moduleStates || {},
        },
        entry: {
          id,
          name: proj.projectMeta?.name || 'Importiert',
          cycle: proj.projectMeta?.cycle || DEFAULT_CYCLE,
          created: proj.projectMeta?.created || now,
          modified: proj.projectMeta?.modified || now,
          status: proj.status || 'active',
        },
      };
    });
    return items;
  }

  /**
   * Modelle und Optimierungen einer Importdatei ziehen in ihre Besitzer (Regel D5).
   * @param {any} project
   * @returns {any}
   * @throws {ImportError}
   * @private
   */
  _adoptImport(project) {
    if (!hasLegacyProjectModels(project)) return project;
    try {
      return adoptProjectModels(project, { phaseFor: (m) => this._phaseFor(m, project.projectMeta?.cycle) }).doc;
    } catch (cause) { throw new ImportError('notExport', { cause }); }
  }

  /** @private */
  async _redactImport(doc) {
    const reg = this._moduleRegistry;
    if (!reg?.loadImportRedactor || !doc.moduleStates) return doc;
    try {
      const moduleStates = await redactImportedModuleStates(doc.moduleStates, doc.phases, (id) => reg.loadImportRedactor(id));
      return { ...doc, moduleStates };
    } catch {
      // Reject the file if its required protection fails.
      throw new ImportError('notExport');
    }
  }

  /**
   * @private
   * @param {import('./storage/storage-adapter.js').ProjectReplacement[]} items
   * @param {any} settings
   * @param {number} requiredBytes
   * @param {ProjectImportOptions} options
   */
  async _storeImport(items, settings, requiredBytes, { expectedProject, signal, estimate, onCommitting }) {
    const importedSettings = this.supportsRevisionedWrites ? settings : undefined;
    const extra = /** @type {Array<[string, string]>} */ (settings && !importedSettings
      ? [[`${this._browserPrefix}settings`, JSON.stringify(settings)]] : []);
    const records = items.reduce((total, { doc }) => total + 1 + Object.keys(doc.moduleStates ?? {}).length
      + instanceModuleIds(doc.phases).size, settings ? 1 : 0);
    const browserBase = importedSettings ? readBrowserSettings(this._browserPrefix) : null;
    const storeBytes = importStorageBytes(measureImportData({ items, settings, browserBase }), { records });
    const quotaEstimate = estimate ?? globalThis.navigator?.storage?.estimate?.bind(globalThis.navigator.storage);
    await assertImportQuota(Math.max(requiredBytes, storeBytes), quotaEstimate);
    if (signal?.aborted) throw new ImportError('cancelled');
    const expected = expectedProject && this._assertProjectImportTarget(expectedProject);
    const expectedProjects = expected ? new Map([[expectedProject.id, expected]])
      : this.supportsRevisionedWrites ? new Map() : undefined;
    const beforeReplace = expectedProject && (() => { this._assertProjectImportTarget(expectedProject); });
    onCommitting?.();
    try {
      await this._adapter.replaceProjects(items.map((item) => ({ ...item, renewLocalBinding: true })),
        extra, { expectedProjects, beforeReplace, importedSettings });
    } catch (cause) {
      if (cause instanceof ImportError) throw cause;
      if (cause?.code === 'projectCompleted' || cause?.code === 'otherTab') throw new ImportError(cause.code, { cause });
      console.error('[StateManager] Import not stored:', cause);
      throw new ImportError('notStored', { cause });
    }
  }

  /**
   * The phase or module last shown in a project, kept in this browser only.
   * @param {string} projectId
   * @returns {import('./storage/storage-adapter.js').LastRoute|null}
   */
  getLastRoute(projectId) {
    return this._adapter.readLastRoute?.(projectId) ?? null;
  }

  /**
   * Remember the phase or module shown in a project.
   * @param {string} projectId
   * @param {import('./storage/storage-adapter.js').LastRoute} route
   * @returns {void}
   */
  setLastRoute(projectId, route) {
    if (projectId) this._adapter.writeLastRoute?.(projectId, route);
  }

  /**
   * Switch to a different project. An unknown id opens the active project.
   * @param {string} projectId
   * @returns {Promise<void>}
   */
  switchProject(projectId) {
    return this._enqueue(async () => {
      const id = this.getProjects().some((p) => p.id === projectId) ? projectId : this._findActiveProject();
      if (id === this._projectId) return;
      this.save();
      await this._withinLimit(this.flushNow());
      await this._open(id, () => this._leaveFor(id));
    });
  }

  /**
   * Store the open project and prepare the state for the next one.
   * @param {string} projectId the next project
   * @private
   */
  _leaveFor(projectId) {
    if (this._revisioned) {
      if (this.hasProjectConflict()) this.captureAgentDraft(() => this.flushPendingWork());
      else this.flushPendingWork();
      if (!this.hasProjectConflict()) this._revisioned.stageStructure(this._projectDoc());
      if (this._revisioned.hasDrafts) this._heldSessions.set(this._projectId, this._revisioned);
      this._adapter.setActiveProjectId(projectId);
      return;
    }
    // Ausstehende, entprellte Modulspeicherungen gehören noch zum alten Projekt:
    // jetzt schreiben, solange `_projectId` das alte ist.
    this.flushPendingWork();
    if (this._projectId) {
      this.save();
      // What is not stored (storage full, other tab) stays in memory.
      this._adapter.leaveProject?.(this._projectId, this._fullProjectDoc());
      this._flush(); // edits made since the flush before; nobody waits for it
    }
    this._adapter.setActiveProjectId(projectId);

    // Seed defaults with the project's cycle so missing persistent state
    // (fresh project, partial LS data) yields the right phase structure.
    // A brand-new project has no saved doc yet that overrides the default
    // projectMeta — seed the name from the project-list entry (set by
    // createProject()) so the header shows the real name immediately.
    const proj = this.getProjects().find(p => p.id === projectId);
    const { settings } = this._state;
    this._state = this._defaultState(proj?.cycle || DEFAULT_CYCLE);
    if (this._settingsFailed) this._state.settings = settings;
    if (proj?.name) this._state.projectMeta.name = proj.name;
    this._moduleCache = new Map();
  }

  // ─── Export / Import ──────────────────────────────────────────

  /**
   * Export full state for the active project as JSON string.
   * Synchronous: reads module states from the in-memory cache.
   * @returns {string}
   */
  exportJSON() {
    // Capture any unsaved live edits before reading the cache.
    this._eventBus.emit('project:before-export');
    this._exportIncomplete = this._adapter.isPartlyLoaded?.(this._projectId) ?? false;
    const exportData = {
      appVersion: VERSION,
      exportedAt: new Date().toISOString(),
      ...this._state,
    };
    // Include all module states for the active project
    exportData.moduleStates = this._redactStates(Object.fromEntries(this._moduleCache), this._state.phases);
    return JSON.stringify(exportData, null, 2);
  }

  /**
   * Modulzustände für einen Export: je Instanz der Haken `redact` ihres
   * Moduls (core/redact.js). Ohne Registry unverändert. Speicher und Cache
   * bleiben ungekürzt.
   * @param {Record<string, any>|undefined} moduleStates
   * @param {object|undefined} phases
   * @returns {Record<string, any>}
   * @throws {Error} wenn ein erklärter Haken nicht geladen ist
   */
  _redactStates(moduleStates, phases) {
    const reg = this._moduleRegistry;
    if (!reg?.redactorOf) return { ...(moduleStates ?? {}) };
    return redactModuleStates(moduleStates, phases, (id) => reg.redactorOf(id));
  }

  /**
   * Replace the active project by a single-project export (see import-file.js
   * for what is accepted). All or nothing: the file is checked and stored
   * before anything changes in memory; if that fails, project and settings
   * stay as they were. Resolves once a reload would see the imported data.
   * @param {string} jsonString
   * @returns {Promise<void>}
   * @throws {ImportError}
   */
  async importJSON(jsonString) {
    const expectedProject = this.captureProjectImport();
    const prepared = readImportFile(jsonString);
    if (prepared.multi) throw new ImportError('notExport');
    await this.importPrepared(prepared, { expectedProject });
  }

  /**
   * Bind a single-project import to the active project and its revisions
   * before opening a file or waiting for the user.
   * @returns {ProjectImportTarget}
   */
  captureProjectImport() {
    this.flushPendingWork();
    const session = this._revisioned;
    return {
      id: this._projectId,
      epoch: this._projectEpoch,
      ...(session && {
        revisions: this._replacementExpectation(session, { requireWritable: true }),
        structureDraft: session.structureDraft,
        drafts: new Map(session.drafts),
      }),
    };
  }

  /** @private @param {ProjectImportTarget} expected */
  _assertProjectImportTarget({ id, epoch, structureDraft, drafts, revisions }) {
    if (this._projectId !== id) throw new ImportError('projectChanged');
    if (!this.getProjects().some((p) => p.id === id)) throw new ImportError('projectDeleted');
    if (this.isCompleted()) throw new ImportError('projectCompleted');
    if (this.getStorageStatus().conflict || this._projectEpoch !== epoch) throw new ImportError('otherTab');
    this.flushPendingWork();
    const session = this._revisioned;
    if (!session && !revisions) return null;
    const expected = session?.importExpectation(revisions?.get(id), structureDraft, drafts);
    if (!expected) throw new ImportError('otherTab');
    return expected;
  }

  /**
   * Store a previously validated and migrated import. Cancellation is only
   * observed before the store operation begins.
   * @param {PreparedProjectImport} prepared
   * @param {ProjectImportOptions} [options]
   * @returns {Promise<void>}
   */
  async importPrepared({ data, multi, requiredBytes, profile }, { expectedProject, signal, estimate, onCommitting } = {}) {
    const options = { signal, estimate, onCommitting };
    const budget = profile && createImportBudget(profile, { signal });
    if (signal?.aborted) throw new ImportError('cancelled');
    if (multi) {
      const items = this._allImportItems(data);
      await this._enqueue(async () => {
        for (const item of items) {
          if (signal?.aborted) throw new ImportError('cancelled');
          item.doc = await this._redactImport(item.doc);
        }
        if (budget) checkPreparedProjectData({ projects: items.map(item => item.doc), settings: data.settings }, budget);
        await this._storeImport(items, data.settings, requiredBytes, options);
        if (data.settings) this._loadBrowserSettings();
      });
      return;
    }
    if (!expectedProject) throw new ImportError('projectChanged');
    const target = expectedProject;
    await this._enqueue(async () => {
      this._assertProjectImportTarget(target);
      if (signal?.aborted) throw new ImportError('cancelled');
      const doc = await this._redactImport(this._adoptImport(data));
      if (budget) checkPreparedProjectData(doc, budget);
      await this._replaceOpenProject(doc, requiredBytes, { ...options, expectedProject: target });
    });
  }

  /** @private @param {any} data @param {number} requiredBytes @param {ProjectImportOptions} options */
  async _replaceOpenProject(data, requiredBytes, options) {
    const defaults = this._defaultState();
    const next = {
      ...this._state,
      settings: data.settings ?? defaults.settings,
      projectMeta: data.projectMeta ?? defaults.projectMeta,
      phases: data.phases,
      phaseAchievement: data.phaseAchievement ?? defaults.phaseAchievement,
      phaseAchievementHistory: data.phaseAchievementHistory ?? defaults.phaseAchievementHistory,
      dashboard: data.dashboard ?? defaults.dashboard,
      chartEdits: data.chartEdits ?? {},
      version: VERSION,
    };
    const moduleStates = data.moduleStates ?? {};
    try {
      await this._storeImport([{ id: this._projectId, doc: { ...this._projectDoc(next), moduleStates } }],
        next.settings, requiredBytes, options);
    } catch (err) {
      // What was edited while writing.
      this._scheduleSave({ quiet: true });
      this._scheduleFlush();
      throw err;
    }

    // Ab hier ist der Speicher neuer als die eingehängten Instanzen: sie
    // verwerfen ihre ausstehende Speicherung und werden nicht mehr
    // zurückgeschrieben (Unload, Projektwechsel) — sonst überdeckte ihr alter
    // Stand den Import derselben Instanz-ids.
    if (this._revisioned) {
      const id = this._projectId;
      await this._openRevisioned(id, () => this._eventBus.emit('project:before-import'));
      // A refresh may fail after the replacement has been confirmed. The
      // storage notice handles the refresh; a reload can read the stored import.
      if (!this._revisionedReadFailed) this._eventBus.emit('project:imported', { data });
      return;
    }
    this._eventBus.emit('project:before-import');
    this._adapter.dropPending(this._projectId);
    this._projectEpoch++;
    this._state = next;
    this._settingsBase = copy(next.settings);
    this._moduleCache = new Map(Object.entries(moduleStates));

    this.save();
    await this._withinLimit(this.flushNow());
    this._eventBus.emit('project:imported', { data });
  }

  /** @private @param {RevisionedSession} session @param {{ requireWritable?: boolean }} [options] */
  _replacementExpectation(session, { requireWritable } = {}) {
    const { projectId, incarnation, structure, instances } = session.confirmed;
    return new Map([[projectId, { incarnation, structureRevision: structure.revision, requireWritable,
      instanceRevisions: new Map([...instances].map(([id, state]) => [id, state.revision])) }]]);
  }

  /**
   * Clear all state for the active project (localStorage + IDB).
   * @returns {Promise<void>}
   */
  reset() { return this._enqueue(() => this._reset()); }

  /** @private */
  async _reset() {
    if (this.hasProjectConflict()) return;
    if (this.supportsRevisionedWrites) {
      const session = this._revisioned;
      if (!session) return;
      await this._adapter.replaceProjects([{ id: session.projectId, doc: this._projectDoc(this._defaultState()) }],
        [], { expectedProjects: this._replacementExpectation(session) });
      const prefix = `${this._browserPrefix}p_${session.projectId}_`;
      for (const key of storageKeys()) if (key.startsWith(prefix)) localStorage.removeItem(key);
      await this._openRevisioned(session.projectId, () => this._eventBus.emit('project:before-import'));
      this._eventBus.emit('project:imported', { data: this._fullProjectDoc() });
      return;
    }
    this._projectId ??= this._findActiveProject();

    // Wipe this project's per-project localStorage keys but keep it
    // registered (the adapter has no "reset one project" primitive).
    const prefix = `${this._browserPrefix}p_${this._projectId}_`;
    Object.keys(localStorage)
      .filter(k => k.startsWith(prefix))
      .forEach(k => localStorage.removeItem(k));

    try {
      await idbDeleteAllForProject(this._projectId);
    } catch (err) {
      console.error('[StateManager] IDB reset failed:', err);
    }

    // Drop any queued adapter writes for this project so they cannot
    // resurrect the data we just wiped.
    this._adapter.dropPending(this._projectId);

    this._projectEpoch++;
    this._state = this._defaultState();
    this._moduleCache.clear();
  }

  /**
   * Approximate localStorage usage in bytes.
   * @returns {{ used: number, total: number }}
   */
  getStorageUsage() {
    let used = 0;
    for (const key of storageKeys()) {
      if (key.startsWith(this._browserPrefix)) {
        used += (readItem(key) || '').length * 2; // UTF-16
      }
    }
    return { used, total: 5 * 1024 * 1024 };
  }

  // ─── IDB Write-Behind ─────────────────────────────────────────

  /**
   * Schedule a flush of pending module-state writes to IDB: the first write
   * after a quiet period goes to storage at once, the writes that follow are
   * batched for at most IDB_FLUSH_DELAY.
   *
   * The unload handler cannot be made reliable: a transaction started in
   * `beforeunload` may still be discarded while the browser tears the page
   * down (Bug 012). So a change must not wait for it longer than necessary.
   * The window is therefore short and never extended: as a debounce that
   * restarted with every change it kept the edits of someone working without a
   * pause in memory only.
   * @private
   */
  _scheduleFlush() {
    if (this._flushTimer !== null) return;
    this._flushTimer = setTimeout(() => this._flush(), IDB_FLUSH_DELAY);
    // Straight to the adapter, not via _flush(): that one clears the timer we
    // just armed for whatever else arrives inside the window.
    if (this._revisioned) void this._revisioned.flush();
    else this._adapter.flush();
  }

  /**
   * Flush queued module-state writes to storage. The adapter owns the
   * pending queue, batching, and re-queue-on-failure.
   * @private
   * @returns {Promise<void>}
   */
  async _flush() {
    if (this._flushTimer) {
      clearTimeout(this._flushTimer);
      this._flushTimer = null;
    }
    if (this.supportsRevisionedWrites) {
      await this._revisioned?.flush();
      return;
    }
    return this._adapter.flush();
  }

  /**
   * Speichert einen noch laufenden `save()`-Debounce sofort; läuft keiner,
   * passiert nichts. Laut oder leise entscheidet `_runScheduledSave()` wie
   * beim normalen Ablauf — eine anstehende laute Änderung meldet weiter
   * `state:saved`.
   */
  saveNow() {
    if (!this._saveTimer) return;
    clearTimeout(this._saveTimer);
    this._runScheduledSave();
  }

  /**
   * Force an immediate flush and wait until pending writes reach storage.
   * @returns {Promise<void>}
   */
  async flushNow() {
    if (this._flushTimer) {
      clearTimeout(this._flushTimer);
      this._flushTimer = null;
    }
    if (this.supportsRevisionedWrites) {
      if (!this.hasProjectConflict()) this._revisioned?.stageStructure(this._projectDoc());
      const sessions = [...this._heldSessions.values()];
      if (this._revisioned) sessions.push(this._revisioned);
      await Promise.all(sessions.map(session => session.flush()));
      for (const [id, session] of this._heldSessions) if (!session.hasDrafts) this._heldSessions.delete(id);
      return;
    }
    return this._adapter.flush();
  }

  /**
   * Meldet einen Haken an, der ausstehende Modulspeicherungen sofort schreibt.
   * Er läuft vor dem Projektwechsel und vor jedem Unload-Flush des Speichers.
   * @param {() => void} fn
   * @returns {() => void} Abmeldung
   */
  registerPendingWork(fn) {
    this._pendingWorkHooks.add(fn);
    return () => { this._pendingWorkHooks.delete(fn); };
  }

  /** Führt die angemeldeten Haken aus (Fehler eines Hakens stoppen die übrigen nicht). */
  flushPendingWork() {
    for (const fn of [...this._pendingWorkHooks]) {
      try { fn(); } catch { /* ein Modul darf den Wechsel nicht blockieren */ }
    }
  }

  /**
   * Best-effort flush on page unload. Storage transactions kicked off in
   * beforeunload/visibilitychange are usually allowed to complete even
   * after the handler returns.
   * @private
   */
  _installUnloadFlush() {
    if (typeof window === 'undefined') return;
    // On unload we must commit pending module-state writes *synchronously*.
    // The async flush() defers its IDB transaction to a microtask (it awaits
    // openDB()), which the browser can discard while tearing the page down —
    // so data entered right before an immediate reload/restart is silently
    // lost (Bug 012). flushSync() issues the transaction in this stack frame
    // using the already-open connection; we fall back to the async flush when
    // the adapter has no sync path or the connection was not yet open.
    // Erst die entprellten Modulspeicherungen schreiben (sonst käme ihr Stand
    // erst mit dem nächsten Flush in den Speicher, den der Unload nicht mehr
    // abwartet), dann die Transaktion absetzen.
    const flush = () => {
      this.flushPendingWork();
      if (this.supportsRevisionedWrites) {
        this._revisioned?.flushSync();
        for (const session of this._heldSessions.values()) session.flushSync();
        return;
      }
      if (typeof this._adapter.flushSync === 'function') this._adapter.flushSync();
      else this._adapter.flush();
    };
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') flush();
      else if (this._revisioned) void this._onRemoteChange();
    });
    window.addEventListener('pagehide', flush);
    window.addEventListener('beforeunload', flush);
  }

  // ─── Internal ───────────────────────────────────────────────

  /**
   * Debounced save. The save is quiet only when every change since the last
   * one asked for quiet.
   * @param {{ quiet?: boolean }} [options]
   */
  _scheduleSave({ quiet = false } = {}) {
    if (!quiet) this._loudSavePending = true;
    if (this._saveTimer) clearTimeout(this._saveTimer);
    this._saveTimer = setTimeout(() => this._runScheduledSave(), AUTOSAVE_DELAY);
  }

  _runScheduledSave() {
    this._saveTimer = null;
    const quiet = !this._loudSavePending;
    this._loudSavePending = false;
    this.save({ quiet });
  }

  /**
   * Ensure a project ID is set, reading/creating via the adapter registry.
   * Legacy single-project migration now lives in the adapter (see Task 5).
   * @private
   */
  _findActiveProject() {
    const activeId = this._adapter.getActiveProjectId();
    const projects = this._adapter.listProjects();
    if (activeId && projects.some(p => p.id === activeId)) return activeId;

    // First run — create a default project (adapter activates it).
    if (projects.length === 0) return this._adapter.createProject('Neues Projekt', DEFAULT_CYCLE);

    // activeId invalid — pick first project.
    this._adapter.setActiveProjectId(projects[0].id);
    return projects[0].id;
  }

  /**
   * Keep project name in sync in the project list.
   * @private
   */
  _updateProjectList() {
    const meta = this._state.projectMeta;
    const patch = { name: meta.name, modified: meta.modified };
    if (meta.cycle) patch.cycle = meta.cycle;
    this._adapter.updateProjectEntry(this._projectId, patch);
  }
}
