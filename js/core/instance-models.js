import { detachedGroupStarted, rememberDetachedWrite, takeDetachedSteps } from './detached-history.js';
import { ModuleHistory } from './module-history.js';
import { activeContext, replaceFields, schemaOf, setModelContext } from './model.js';
import { loadModel } from './initial-model.js';
import { sameState } from './plain-state.js';

/**
 * @typedef {{ kind: 'remote' } | { kind: 'snapshot' } | { kind: 'inverse', commands: object[] }} PublishedHistory
 * @typedef {{
 *   projectId: string, incarnation: string|null, epoch: number, instanceId: string, moduleId: string,
 *   model: any, history: ModuleHistory|null, mode: 'snapshot'|'inverse'|null, saved: object|null,
 *   revision: string|null, released: boolean, joinDetached: boolean,
 *   refresh?: (value: object|null) => void, syncHistory?: () => void,
 *   restore: (model: object, value: object|null) => void,
 * }} InstanceModel
 */

/** Close a step and drop history whose starting state is no longer available. @param {InstanceModel} record */
export function resetInstanceHistory(record) {
  record.history?.reset(record.mode === 'snapshot' ? JSON.stringify(record.model.toJSON()) : null);
  record.joinDetached = false;
  record.syncHistory?.();
}

/**
 * Models and undo stacks for the current project activation, independent of the workspace.
 * @param {{stateManager: any, loadModule: (id: string) => Promise<any>, findModule: (id: string) => string|undefined, eventBus: any, i18n?: any, missing: () => Error}} deps
 */
export function createInstanceModels({ stateManager, loadModule, findModule, eventBus, i18n, missing }) {
  /** @type {Map<string, { moduleId: string, promise: Promise<InstanceModel|null>, record?: InstanceModel }>} */
  const entries = new Map();
  let projectId;
  let epoch;
  let incarnation;

  function updateScope() {
    const currentProject = stateManager.getActiveProjectId?.();
    const currentEpoch = stateManager.getProjectEpoch?.();
    const currentIncarnation = stateManager.getProjectIncarnation?.() ?? stateManager.getLocalProjectBinding?.() ?? null;
    const projectChanged = currentProject !== projectId || currentEpoch !== epoch || currentIncarnation !== incarnation;
    if (projectChanged) {
      for (const id of entries.keys()) release(projectId, id);
    }
    projectId = currentProject;
    epoch = currentEpoch;
    incarnation = currentIncarnation;
  }

  function prune() {
    updateScope();
    for (const [id, entry] of entries) {
      if (findModule(id) !== entry.moduleId) release(projectId, id);
    }
  }

  function refreshContext() {
    updateScope();
    const context = activeContext(stateManager);
    for (const { record } of entries.values()) {
      if (record && !record.refresh && schemaOf(record.model)) setModelContext(record.model, context);
    }
  }

  /** @param {string} owner @param {string} id */
  function release(owner, id) {
    if (owner !== projectId) return;
    const record = entries.get(id)?.record;
    if (record) {
      record.released = true;
      record.history?.reset(null);
      record.syncHistory?.();
      record.refresh = undefined;
      record.syncHistory = undefined;
    }
    entries.delete(id);
  }

  /** @param {string} id */
  function get(id) {
    updateScope();
    const entry = entries.get(id);
    return entry && findModule(id) === entry.moduleId ? entry.record ?? null : null;
  }

  /** @param {string} id @returns {Promise<InstanceModel|null>} */
  async function ensure(id) {
    updateScope();
    const moduleId = findModule(id);
    if (!moduleId) throw missing();
    const existing = entries.get(id);
    if (existing?.moduleId === moduleId) return existing.promise;
    if (existing) release(projectId, id);
    const entry = { moduleId, promise: null, record: undefined };
    entry.promise = (async () => {
      const module = await loadModule(moduleId);
      updateScope();
      if (entries.get(id) !== entry || findModule(id) !== moduleId) throw missing();
      // Keep supporting modules that provide their own init and no detached contract.
      if (typeof module?.loadDetached !== 'function') return null;
      const services = { instanceId: id, eventBus, stateManager, i18n };
      const saved = stateManager.getModuleState(id);
      const model = module.loadDetached(saved, services);
      const { mode = null, depth } = module.historyOptions ?? {};
      const history = mode ? new ModuleHistory({ depth }) : null;
      const restore = module.restoreModel
        ? (target, value) => module.restoreModel(target, value, services)
        : (target, value) => {
          const fresh = value === null
            ? module.loadDetached(null, services)
            : loadModel(module.Model, value, activeContext(stateManager));
          if (schemaOf(target)) replaceFields(target, fresh);
          else Object.assign(target, fresh);
        };
      /** @type {InstanceModel} */
      const record = { projectId, incarnation, epoch, instanceId: id, moduleId, model, history, mode, saved,
        revision: null, released: false, joinDetached: false, restore };
      resetInstanceHistory(record);
      if (mode === 'inverse') {
        const steps = takeDetachedSteps(saved);
        for (const commands of steps?.undo ?? []) history.recordInverse(commands, []);
        record.joinDetached = Boolean(steps?.undo.length && detachedGroupStarted(id));
      }
      entry.record = record;
      return record;
    })().catch((error) => {
      if (entries.get(id) === entry) entries.delete(id);
      throw error;
    });
    entries.set(id, entry);
    return entry.promise;
  }

  /** @param {InstanceModel} record @param {object|null} value */
  function restore(record, value) {
    if (record.refresh) record.refresh(value);
    else record.restore(record.model, value);
    record.saved = value;
  }

  /** @param {string} id @param {object|null} before @param {object|null} after @param {object[]|null} inverses */
  function detachedWrite(id, before, after, inverses) {
    const record = get(id);
    const joins = detachedGroupStarted(id);
    rememberDetachedWrite(id, before, after, inverses);
    if (!record || before === after) return;
    restore(record, after);
    if (record.mode === 'inverse') {
      takeDetachedSteps(after);
      if (inverses === null) resetInstanceHistory(record);
      else if (inverses.length) {
        record.history.begin();
        if (joins && record.joinDetached) record.history.joinLast();
        record.history.recordInverse([...inverses].reverse(), []);
        record.history.end();
        record.joinDetached = detachedGroupStarted(id);
      }
    } else if (record.history) {
      record.history.end();
      record.history.record(JSON.stringify(record.model.toJSON()));
    }
    record.syncHistory?.();
  }

  // StateManager emits synchronously when confirmation changes the visible cache.
  // Active publication has the history metadata and applies the change itself.
  const publishing = new Set();

  /** @param {string} id */
  function remoteChanged(id) {
    const record = get(id);
    if (!record || publishing.has(id)) return;
    const value = stateManager.getModuleState(id);
    if (record.saved === value) return;
    if (sameState(record.saved, value)) {
      record.saved = value;
      return;
    }
    restore(record, value);
    resetInstanceHistory(record);
  }

  /**
   * Publish an adapter-confirmed value for the exact prepared record and CAS base.
   * `beforeRevision` is null only when no confirmed instance state exists.
   * @param {{projectId: string, incarnation: string, epoch: number, instanceId: string, before: object|null,
   *   after: object|null, revision: string, history: PublishedHistory, record: InstanceModel, beforeRevision: string|null}} change
   */
  function publishCommitted(change) {
    const { instanceId: id, beforeRevision, revision, before, after, history: contribution } = change;
    const record = get(id);
    if (!record || record !== change.record || publishing.has(id) || record.projectId !== change.projectId
        || record.incarnation !== change.incarnation || record.epoch !== change.epoch || record.revision === revision) return false;
    if (typeof stateManager.getConfirmedInstance !== 'function') return false;
    const confirmed = stateManager.getConfirmedInstance(id);
    if ((confirmed?.revision ?? null) !== beforeRevision) return false;

    const previouslyVisible = stateManager.getModuleState(id);
    publishing.add(id);
    try {
      if (!stateManager.publishRevisionedInstance({ ...change, value: after })) return false;
    } finally {
      publishing.delete(id);
    }
    if (get(id) !== record) return false;
    record.revision = revision;
    const visible = stateManager.getModuleState(id);
    const keepsDraft = !sameState(visible, after);
    if (!keepsDraft && visible !== record.saved) restore(record, visible);

    const { history, mode } = record;
    if (mode === 'inverse' && contribution.kind === 'inverse' && keepsDraft) {
      // The confirmed operation's row positions belong to a different branch
      // from the visible draft. Retain the steps that still describe that draft.
      if (!sameState(record.saved, visible)) resetInstanceHistory(record);
      return true;
    }
    if (history && contribution.kind === 'remote') {
      if (!keepsDraft) resetInstanceHistory(record);
    } else if (history && !sameState(before, after)) {
      history.end();
      if (mode === 'snapshot' && contribution.kind === 'snapshot') {
        if (before !== null) {
          const base = JSON.stringify(before);
          if (!history.isCurrent(base)) history.reset(base);
        }
        history.record(JSON.stringify(keepsDraft ? after : record.model.toJSON()));
        if (keepsDraft) history.record(JSON.stringify(visible));
      } else if (mode === 'inverse' && contribution.kind === 'inverse' && contribution.commands.length) {
        if (!sameState(previouslyVisible, before) && !sameState(previouslyVisible, after)) {
          history.reset(null);
        }
        history.recordInverse([...contribution.commands].reverse(), []);
      }
      record.joinDetached = false;
      record.syncHistory?.();
    }
    return true;
  }

  return { ensure, get, release, prune, refreshContext, detachedWrite, remoteChanged, publishCommitted };
}
