import { EventBus } from '../event-bus.js';
import { cloneState, sameState } from '../plain-state.js';
import { instanceModuleIds } from '../redact.js';
import { committedInstanceValue } from '../storage/storage-adapter.js';
import { uid } from '../uid.js';
import { registerReader } from '../source-reader.js';
import { cyrb53 } from '../hash.js';
import { stripPaths } from '../view-fields.js';

/** @typedef {import('../storage/storage-adapter.js').CommitRequest} CommitRequest */
/** @typedef {import('../storage/storage-adapter.js').CommitOutcome} CommitOutcome */

/** @param {string} code @param {string} [instanceId] */
function failure(code, instanceId) {
  return Object.assign(new Error(code), { code, instanceId });
}

/** @param {string[]} keys @param {object|null} before @param {object} after */
function viewChanges(keys, before, after) {
  const has = (value, key) => Object.hasOwn(value ?? {}, key);
  return {
    keys,
    changed: Object.fromEntries(keys.filter(key => has(after, key)
      && (!has(before, key) || !sameState(before[key], after[key]))).map(key => [key, after[key]])),
    removed: keys.filter(key => has(before, key) && !has(after, key)),
  };
}

/**
 * Prepare instance and structure changes in the exact project activation that
 * authorized the run. Only a Store receipt can publish its prepared changes.
 * @param {{projectId: string, incarnation: string, instances: import('../instances.js').InstancesService,
 *   stateManager: any, assertScope: () => void, host?: any}} deps
 */
export function createInstanceRun({ projectId, incarnation, instances, stateManager, assertScope, host }) {
  const epoch = stateManager.getProjectEpoch();
  const operationId = uid();
  const targets = new Map();
  const loading = new Map();
  const dependencies = new Map();
  const additions = new Map();
  const views = new Map();
  const pendingModelChanges = new Set();
  const structuralEvents = [];
  const events = [];
  const afterPublication = new Map();
  let localBus = new EventBus();
  let structure;
  let originalStructure;
  let structureDraft;
  let structureTouched = false;
  let dataVersion = 0;
  let discarded = false;
  let publicationPending = false;
  /** @type {Promise<CommitOutcome>|undefined} */
  let committing;

  const sameScope = () => stateManager.getActiveProjectId() === projectId
    && stateManager.getProjectIncarnation() === incarnation && stateManager.getProjectEpoch() === epoch;
  function assertCurrent() {
    assertScope();
    if (discarded || !sameScope()) throw failure('scope_changed');
  }

  const bus = {
    on: (name, callback) => localBus?.on(name, callback),
    off: (name, callback) => localBus?.off(name, callback),
    once: (name, callback) => localBus?.once(name, callback),
    defer(instanceId, callback) {
      if (!discarded) afterPublication.set(instanceId, callback);
    },
    emit(name, payload) {
      if (discarded) return;
      events.push({ name, payload });
      localBus?.emit(name, payload);
    },
  };

  function ownStructure() {
    return structure?.value;
  }
  function moduleOf(id) {
    return instanceModuleIds(state.get('phases') ?? {}).get(id);
  }

  const captureInputs = host?.flushAgentInput
    ? ids => { for (const id of ids) host.flushAgentInput(id, true); } : undefined;

  async function synchronize(instanceIds) {
    assertCurrent();
    const snapshot = await stateManager.synchronizeAgentProject(projectId, instanceIds, assertCurrent, captureInputs);
    assertCurrent();
    if (snapshot.status === 'missing') throw failure('scope_changed');
    return snapshot;
  }

  async function readStructure() {
    assertCurrent();
    if (!structure) {
      await stateManager.flushAgentDraft();
      assertCurrent();
      await synchronize([]);
      assertCurrent();
      if (!structure) {
        const confirmed = stateManager.getAgentStructure();
        structure = { revision: confirmed.revision, value: cloneState(confirmed.value) };
      }
    }
    return structure.value;
  }

  async function prepareStructure() {
    assertCurrent();
    if (!structureTouched) {
      await stateManager.flushAgentDraft();
      assertCurrent();
      await readStructure();
      assertCurrent();
      const confirmed = stateManager.getAgentStructure();
      structureDraft = stateManager.getAgentDraft();
      if (structureDraft || structure.revision !== confirmed.revision) throw failure('stale_revision');
      originalStructure = cloneState(structure.value);
      structureTouched = true;
    }
    if (stateManager.isCompleted()) throw failure('project_completed');
    if (!structureCurrent()) throw failure('stale_revision');
  }

  async function changeStructure(fn) {
    await prepareStructure();
    assertCurrent();
    const result = await fn(structure.value);
    assertCurrent();
    ++dataVersion;
    return result;
  }

  function structureCurrent() {
    return !structureTouched || stateManager.getAgentStructure()?.revision === structure.revision
      && stateManager.getAgentDraft() === structureDraft;
  }

  const state = {
    get(path) {
      const [key, ...parts] = path.split('.');
      const current = ownStructure();
      if (!current || !Object.hasOwn(current, key)) return stateManager.get(path);
      return parts.reduce((value, part) => value?.[part], current[key]);
    },
    set(path, value) {
      const [key, ...parts] = path.split('.');
      if (!structureTouched || !(key === 'phases' || key === 'chartEdits')) throw failure('stale_revision');
      const parent = parts.slice(0, -1).reduce((item, part) => item[part], parts.length ? structure.value[key] : structure.value);
      parent[parts.at(-1) ?? key] = value;
    },
    getProjectCycle: () => state.get('projectMeta.cycle') ?? stateManager.getProjectCycle(),
    getActiveProjectId: () => projectId,
    isCompleted: () => stateManager.isCompleted(),
    getModuleState: (id) => targets.get(id)?.model?.toJSON() ?? additions.get(id) ?? null,
    setModuleState: (id, value) => additions.set(id, value),
    copyChartEdits(fromId, toId) {
      const edits = structure.value.chartEdits;
      if (edits?.[fromId]) edits[toId] = cloneState(edits[fromId]);
    },
  };

  function addTarget(id, moduleId, base, record, load) {
    const commands = [];
    let covered = 0;
    const onInverses = (list, writes) => {
      if (!list.length) return;
      commands.push(...list);
      covered += writes;
    };
    const finish = (loaded) => {
      const model = loaded?.model;
      const startWrites = model?.$contentWrites;
      const before = model?.toJSON() ?? base.value;
      const target = { ...loaded, model, base, record, moduleId,
        liveWrites: record?.model.$contentWrites,
        before, startWrites, activeWrites: 0, projectedInput: loaded?.mode === 'inverse' ? startWrites : before,
        history: () => loaded?.mode === 'snapshot' ? { kind: 'snapshot' }
          : loaded?.mode === 'inverse' && model.$contentWrites - startWrites === covered
            ? { kind: 'inverse', commands } : { kind: 'remote' },
      };
      targets.set(id, target);
      return target;
    };
    const loaded = load(onInverses);
    return loaded?.then ? loaded.then(finish) : finish(loaded);
  }

  function isAdded(id) {
    return structureTouched && !instanceModuleIds(originalStructure.phases).has(id);
  }

  function modelSync(id) {
    assertCurrent();
    const moduleId = moduleOf(id);
    if (!moduleId) throw failure('unknown_instance', id);
    const target = targets.get(id) ?? dependencies.get(id);
    if (target) return target;
    const created = isAdded(id);
    const base = stateManager.getConfirmedInstance(id) ?? { revision: null, value: null };
    // A synchronous derivation can use an already-loaded dependency. A later
    // write still prepares the dependency as an explicit target.
    const value = created ? additions.get(id) ?? null : base.value;
    const loaded = instances.loadRunModelSync(id, moduleId, value, bus);
    const record = instances.getRunModelRecord(id);
    const dependency = { ...loaded, base, record, liveWrites: record?.model.$contentWrites };
    dependencies.set(id, dependency);
    return dependency;
  }

  const source = Object.freeze({
    read: (id, options) => modelSync(id).read(source, options),
    list({ modules } = {}) {
      return Object.entries(state.get('phases') ?? {}).flatMap(([phase, records]) =>
        records.filter(record => !modules || modules.includes(record.moduleId)).map(({ instanceId, moduleId, customName }) =>
          ({ instanceId, moduleId, phase, title: customName ?? '' })));
    },
    async ensureLoaded(id) {
      assertCurrent();
      const moduleId = moduleOf(id);
      if (!moduleId) throw failure('unknown_instance', id);
      if (instances.isRunModuleLoaded(moduleId)) return false;
      await prepare(id);
      assertCurrent();
      return true;
    },
  });

  registerReader(state, source.read, source.ensureLoaded);

  async function loadTarget(id) {
    const staged = isAdded(id);
    if (!staged) {
      if (!stateManager.getConfirmedInstance(id)) {
        await stateManager.flushAgentDraft();
        assertCurrent();
      }
      // Capture local input before asking the Store for the command's base.
      await host?.prepareAgentTarget?.(id, assertCurrent);
      assertCurrent();
      // Not only this instance: `read` also computes from the confirmed values
      // of its sources, and a local change there may still be a draft.
      await stateManager.flushAgentDrafts();
      assertCurrent();
      await synchronize([id]);
      assertCurrent();
    }
    const moduleId = moduleOf(id);
    if (!moduleId || !staged && !stateManager.getConfirmedInstance(id)) throw failure('unknown_instance', id);
    const record = staged ? null : await instances.ensureModel(id);
    assertCurrent();
    const base = stateManager.getConfirmedInstance(id) ?? { revision: null, value: additions.get(id) ?? null };
    const priorDependency = dependencies.get(id);
    if (priorDependency && priorDependency.base.revision !== base.revision) throw failure('stale_revision', id);
    const liveWrites = record?.model.$contentWrites;
    const target = await addTarget(id, moduleId, base, record, onInverses => (
      instances.loadRunModel(id, moduleId, base.value, bus, onInverses, assertCurrent)));
    assertCurrent();
    target.liveWrites = liveWrites;
    return target;
  }

  async function prepare(id) {
    assertCurrent();
    if (!moduleOf(id)) throw failure('unknown_instance', id);
    if (targets.has(id)) return targets.get(id);
    if (!loading.has(id)) loading.set(id, loadTarget(id).finally(() => loading.delete(id)));
    const target = await loading.get(id);
    assertCurrent();
    return target;
  }

  function targetCurrent(id, target) {
    return (stateManager.getConfirmedInstance(id)?.revision ?? null) === target.base.revision
      && !stateManager.getAgentDraft(id)
      && (!target.record || instances.hasRunModel(id, target.record) && target.liveWrites === target.record.model.$contentWrites);
  }

  function preparedDataVersion() {
    for (const target of pendingModelChanges) {
      // Inverse Models count their content writes. Snapshot Models can also
      // edit nested data in place, so compare those against the last input.
      const input = target.mode === 'inverse' ? target.model.$contentWrites : target.model.toJSON();
      if (!sameState(input, target.projectedInput)) {
        target.projectedInput = input;
        ++dataVersion;
      }
      if (!target.activeWrites) pendingModelChanges.delete(target);
    }
    return dataVersion;
  }

  async function read(id, options) {
    const target = await prepare(id);
    assertCurrent();
    if (!target.read) throw failure('unknown_instance', id);
    let version = preparedDataVersion();
    while (version && views.get(id)?.readVersion !== version && host?.projectAgentTasks) {
      await host.projectAgentTasks({ instanceId: id, moduleId: target.moduleId, model: target.model, source, instanceRun: run });
      assertCurrent();
      const currentVersion = preparedDataVersion();
      if (currentVersion === version) break;
      version = currentVersion;
    }
    const taskStatus = { ...host?.getAgentTaskStatus?.(id) };
    for (const [name, entry] of views.get(id)?.autoStatus ?? []) {
      if (entry.version === undefined || entry.version === version) taskStatus[name] = entry.status;
    }
    return target.read(source, options, Object.keys(taskStatus).length ? taskStatus : undefined);
  }

  function viewState(id) {
    if (!views.has(id)) views.set(id, { transient: new Map(), afterCommit: new Map() });
    return views.get(id);
  }

  async function publishViews(accept) {
    for (const [id, view] of views) {
      const isCurrent = () => sameScope() && Boolean(moduleOf(id)) && accept(id);
      const callbacks = [...view.afterCommit.values()];
      view.afterCommit.clear();
      for (const apply of callbacks) {
        if (!isCurrent()) break;
        try { await apply(isCurrent); }
        catch (error) { console.warn('[api] publish confirmed view failed', error); }
      }
    }
  }

  async function write(id, fn) {
    assertCurrent();
    if (stateManager.isCompleted()) throw failure('project_completed');
    const target = await prepare(id);
    assertCurrent();
    if (stateManager.isCompleted()) throw failure('project_completed');
    if (!targetCurrent(id, target)) throw failure('stale_revision', id);
    if (!target.model) throw failure('unknown_instance', id);
    pendingModelChanges.add(target);
    ++target.activeWrites;
    try {
      const result = await fn(target.model, source);
      assertCurrent();
      return result;
    } finally {
      --target.activeWrites;
    }
  }

  function discard() {
    discarded = true;
    localBus = null;
    targets.clear();
    dependencies.clear();
    views.clear();
    pendingModelChanges.clear();
    afterPublication.clear();
    events.length = 0;
    structuralEvents.length = 0;
  }

  /** @returns {Promise<CommitOutcome>} */
  async function submit() {
    assertCurrent();
    const structureChanged = structureTouched && !sameState(originalStructure, structure.value);
    const changes = [];
    for (const [id, target] of targets) {
      if (!moduleOf(id)) continue;
      const after = target.model?.toJSON() ?? target.base.value;
      if (isAdded(id) || !sameState(target.before, after)) changes.push({ id, target, after });
    }
    const empty = !structureChanged && !changes.length;
    const changedIds = new Set(changes.map(({ id }) => id));
    // A command can produce a display result without changing stored content.
    // A run that wrote and then reverted content must still omit its events.
    const displayEvents = events.filter(({ name, payload }) => {
      if (name !== 'command:executed' || changedIds.has(payload?.instanceId)) return false;
      const target = targets.get(payload?.instanceId);
      return target?.model && target.startWrites === target.model.$contentWrites;
    });
    const publishDisplayEvents = () => {
      for (const { name, payload } of displayEvents) {
        const id = payload.instanceId;
        if (sameScope() && moduleOf(id) && targetCurrent(id, targets.get(id))) instances.emitRunEvent(name, payload);
      }
    };
    /** @returns {CommitOutcome} */
    const emptyReceipt = () => {
      return { status: 'committed', operationId, structureRevision: stateManager.getAgentStructure()?.revision,
        instanceRevisions: new Map(), instanceViews: new Map() };
    };
    if (empty && !displayEvents.length && ![...views.values()].some(view => view.afterCommit.size)) return emptyReceipt();
    const bases = new Map([...dependencies, ...targets]);
    let guardError;
    /** @type {import('../storage/storage-adapter.js').BeforeCommit} */
    const beforeCommit = () => {
      try {
        assertCurrent();
        // Dependencies contribute expected revisions but their editors remain untouched.
        for (const id of targets.keys()) host?.flushAgentInput?.(id);
        assertCurrent();
      } catch (err) {
        if (err?.code !== 'scope_changed' && err?.code !== 'consent_denied') guardError = err;
        return 'cancelled';
      }
      return structureCurrent() && [...bases].every(([id, target]) => targetCurrent(id, target)) ? null : 'conflict';
    };
    const refused = beforeCommit();
    if (guardError) throw guardError;
    if (refused) return { status: refused };
    if (stateManager.isCompleted()) return { status: 'read_only' };
    if (empty) {
      publishDisplayEvents();
      await publishViews(id => targetCurrent(id, bases.get(id)));
      return emptyReceipt();
    }
    if (structureChanged) structure.value.projectMeta.modified = new Date().toISOString();
    /** @type {CommitRequest} */
    const request = {
      projectId, incarnation, operationId,
      structure: structureChanged ? { expectedRevision: structure.revision, value: cloneState(structure.value) } : undefined,
      expectedInstances: new Map([...bases].filter(([, target]) => target.base.revision !== null)
        .map(([id, target]) => [id, target.base.revision])),
      instances: changes.map(({ id, target, after }) => ({
        instanceId: id, expectedRevision: target.base.revision, value: after,
        view: target.viewKeys?.length && after ? viewChanges(target.viewKeys, target.base.value, after) : undefined,
      })),
    };
    /** @param {CommitOutcome} outcome */
    const publish = async (outcome) => {
      if (!sameScope()) return;
      if (outcome.status !== 'committed') {
        if (outcome.status !== 'unconfirmed' && outcome.status !== 'cancelled') {
          try { await synchronize(undefined); } catch { /* The outcome already explains the failure. */ }
        }
        return;
      }
      const affected = [...targets.keys()].filter(id => stateManager.getConfirmedInstance(id));
      if (captureInputs && affected.length) stateManager.captureAgentDraft(() => captureInputs(affected));
      if (!sameScope()) return;
      const confirmedStructure = stateManager.getAgentStructure()?.revision;
      if (request.structure && confirmedStructure === request.structure.expectedRevision) {
        // A Workspace that mounts the new member on the structure event must
        // already see its confirmed state and revision.
        const added = new Map([...outcome.instanceRevisions].filter(([id]) => isAdded(id))
          .map(([id, revision]) => {
            const change = request.instances.find(candidate => candidate.instanceId === id);
            return [id, { revision, value: committedInstanceValue(change?.value ?? null, change?.view?.keys ?? [], outcome, id) }];
          }));
        stateManager.publishRevisionedStructure({ projectId, incarnation, writable: !stateManager.isCompleted(),
          preserveDraft: true, added, structure: { revision: outcome.structureRevision, value: request.structure.value } });
      }
      const published = new Map();
      for (const { id, target, after } of changes) {
        if (!sameScope()) break;
        // A newly created instance has no live record until the structural
        // receipt installs its membership in the session.
        const record = target.record ?? await instances.ensureModel(id).catch(() => null);
        if (!sameScope()) break;
        if (!target.record) target.record = record;
        const revision = outcome.instanceRevisions.get(id);
        const value = committedInstanceValue(after, target.viewKeys ?? [], outcome, id);
        if (!record) {
          if (isAdded(id) && stateManager.getConfirmedInstance(id)?.revision == null) {
            stateManager.publishRevisionedInstance({ projectId, incarnation, instanceId: id, revision, value, preserveDraft: true });
          }
          continue;
        }
        if (instances.publishCommitted({ record, projectId, incarnation, epoch, instanceId: id,
          beforeRevision: target.base.revision, before: target.before, after: value, revision, history: target.history() })) {
          published.set(id, record.model.$contentWrites);
        }
      }
      if (!sameScope()) return;
      for (const id of published.keys()) {
        instances.runPublished(afterPublication.get(id));
        instances.emitRunEvent('data:changed', `module:${id}`);
      }
      for (const { name, payload } of events) {
        if (published.has(payload?.instanceId)) instances.emitRunEvent(name, payload);
      }
      publishDisplayEvents();
      if (structureChanged && stateManager.getAgentStructure()?.revision === outcome.structureRevision) {
        const before = instanceModuleIds(originalStructure.phases);
        const after = instanceModuleIds(structure.value.phases);
        const effectiveEvents = structuralEvents.filter(({ name, payload }) => name === 'module:removed'
          ? before.has(payload.instanceId) && !after.has(payload.instanceId) : after.has(payload.instanceId));
        host?.publishAgentStructure?.(effectiveEvents, sameScope);
      }
      await publishViews(id => {
        const change = changes.find(candidate => candidate.id === id);
        if (!change) return targetCurrent(id, bases.get(id));
        const record = change.target.record;
        return published.has(id) && record && instances.hasRunModel(id, record)
          && published.get(id) === record.model.$contentWrites && !stateManager.getAgentDraft(id)
          && stateManager.getConfirmedInstance(id)?.revision === outcome.instanceRevisions.get(id);
      });
      if (sameScope()) for (const id of affected) void stateManager.flushAgentDraft(id);
    };

    /** @param {CommitOutcome} receipt @param {boolean} [recovering] */
    const confirm = async (receipt, recovering = false) => {
      if (!sameScope()) return;
      if (recovering && receipt.status === 'committed') {
        // A receipt can acknowledge an older write. Refresh only if the
        // Store has moved, so a plain lost response keeps the Undo chain.
        const ids = request.instances.map(change => change.instanceId);
        const latest = await stateManager.readRevisionedProject(projectId, { instanceIds: ids });
        if (!sameScope() || latest.status !== 'current' || latest.incarnation !== incarnation) return;
        const moved = request.structure && latest.structure.revision !== receipt.structureRevision
          || request.instances.some(({ instanceId, value, view }) => {
            const stored = latest.instances.get(instanceId);
            return stored?.revision !== receipt.instanceRevisions.get(instanceId)
              || !sameState(stored?.value, committedInstanceValue(value, view?.keys ?? [], receipt, instanceId));
          });
        if (moved) {
          const current = await stateManager.synchronizeAgentProject(projectId, request.structure ? undefined : ids,
            () => { if (!sameScope()) throw failure('scope_changed'); }, captureInputs);
          if (current.status !== 'current') return;
        }
      }
      await publish(receipt);
    };
    /** @param {import('../storage/storage-adapter.js').CommittedProject} [receipt] */
    const recover = (receipt) => {
      publicationPending = true;
      stateManager.recoverAgentCommit(request, async result => {
        await confirm(result, true);
        publicationPending = false;
      }, beforeCommit, receipt);
    };
    /** @type {CommitOutcome} */
    let outcome;
    assertCurrent();
    try { outcome = await stateManager.commitProject(request, beforeCommit); }
    catch { outcome = { status: 'unconfirmed' }; }
    if (outcome.status === 'cancelled' && guardError) throw guardError;
    const recovering = outcome.status === 'unconfirmed';
    if (recovering) {
      try {
        outcome = await stateManager.readCommitOutcome(projectId, incarnation, operationId) ?? outcome;
      } catch { /* The storage recovery path will check again. */ }
    }
    if (outcome.status === 'unconfirmed') recover();
    else {
      try { await confirm(outcome, recovering); }
      catch {
        if (outcome.status === 'committed' && sameScope()) recover(outcome);
      }
    }
    return outcome;
  }

  const run = {
    state, source, read, write, readStructure, changeStructure, prepareStructure, prepare, viewState,
    preparedDataVersion,
    hasPendingPublication: () => publicationPending,
    isCurrent: sameScope, isNew: isAdded, assertScope: assertCurrent,
    noteStructureEvent: (name, payload) => structuralEvents.push({ name, payload }),
    readBase(id, receipt) {
      const target = targets.get(id);
      const revision = receipt?.instanceRevisions.get(id);
      const value = revision ? target?.model?.toJSON() ?? target?.before : target?.before;
      return { revision: revision ?? target?.base.revision ?? null,
        content: cyrb53(JSON.stringify(stripPaths(value, target?.viewKeys ?? [])) ?? ''),
        identity: target?.record?.identity ?? null };
    },
    structureBase(receipt) {
      const changed = structureTouched && !sameState(originalStructure, structure.value);
      return { revision: (changed ? receipt?.structureRevision : null) ?? structure?.revision ?? null,
        content: stateManager.getStructureRevision(structure?.value.phases) };
    },
    hasPreparedDelta: () => structureTouched && !sameState(originalStructure, structure.value)
      || [...targets.values()].some(target => target.model && !sameState(target.before, target.model.toJSON())),
    commit: () => (committing ??= submit()), discard,
  };
  return run;
}
