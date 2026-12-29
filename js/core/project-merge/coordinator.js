import { deepFreeze } from '../deep-freeze.js';
import { loadModel } from '../initial-model.js';
import { activeContext } from '../model.js';
import { instanceModuleIds } from '../redact.js';
import { committedInstanceValue } from '../storage/storage-adapter.js';
import { uid } from '../uid.js';
import { applyContentDelta, mergeContent } from './content.js';
import { sameContentValue as equal } from './validate.js';

/** @typedef {import('../storage/revisioned-session.js').InteractiveIntent} InteractiveIntent */
/** @typedef {import('../storage/revisioned-session.js').StructureIntent} StructureIntent */
/** @typedef {import('../storage/revisioned-session.js').MergeAcknowledgement} MergeAcknowledgement */
/** @typedef {import('../storage/revisioned-session.js').RebaseMergedDraft} RebaseMergedDraft */
/** @typedef {InteractiveIntent|StructureIntent} Intent */
/** @typedef {import('../storage/storage-adapter.js').RevisionedProject} Snapshot */
/** @typedef {Extract<Snapshot, {status:'current'}>} Current */
/** @typedef {import('../storage/storage-adapter.js').CommitRequest} CommitRequest */
/** @typedef {import('../storage/storage-adapter.js').CommitOutcome} CommitOutcome */
/** @typedef {import('../storage/storage-adapter.js').CommittedProject} Receipt */
/** @typedef {import('../storage/storage-adapter.js').StoreNotice} Notice */
/** @typedef {import('../instance-models.js').InstanceModel} RecordModel */
/** @typedef {import('../instance-models.js').PublishedHistory} PublishedHistory */
/** @typedef {import('./content.js').Choice} Choice */
/** @typedef {import('./content.js').Conflict} Conflict */
/** @typedef {ReturnType<typeof mergeContent>} Result */
/** @typedef {InteractiveIntent['base']|StructureIntent['base']} Stand */
/** @typedef {{
 *   intent: Intent, remote: Stand|null, moduleId: string|null, generation: object|undefined,
 *   remoteRevision: string|null, remoteValue: object|null, deleted: boolean, readOnly: boolean,
 *   result: Result|null, choices: Map<string, Choice>, evidence: Map<string, Conflict>,
 *   compare: ((choices: Map<string, Choice>) => Result)|null, rebase: RebaseMergedDraft|null,
 *   record: RecordModel|null, viewKeys: string[], mode: RecordModel['mode'],
 * }} Entry */
/** @typedef {{entries: ReadonlyMap<string, Readonly<Pick<Entry, 'intent'|'remote'|'moduleId'|'remoteRevision'|'deleted'|'result'|'choices'>>>,
 *   canConfirm: boolean, saving: boolean, error: 'unconfirmed'|'read_only'|'unavailable'|null, deleted: boolean}} ProjectConflict */
/** @typedef {{projectId:string, incarnation:string, epoch:number}} Scope */
/** @typedef {{ request: CommitRequest, scope: Scope, entries: Map<string, Entry>, receipt?: Receipt }} Submission */
/** @typedef {{scope:Scope, entries:Map<string, Entry>, saving:boolean, deleted:boolean,
 *   displayed:boolean, error:ProjectConflict['error'], pending: Submission|null}} Flow */

const STRUCTURE = 'structure';
const STRUCTURE_PATH = [[STRUCTURE]];
const STRUCTURE_UNIT = JSON.stringify(STRUCTURE_PATH);
const keyOf = (/** @type {Intent} */ intent) => 'instanceId' in intent ? intent.instanceId : STRUCTURE;

/** @param {Intent} a @param {Intent} b */
function sameIntent(a, b) {
  return a === b || a.incarnation === b.incarnation && a.base.revision === b.base.revision
    && equal(a.base.value, b.base.value) && equal(a.local, b.local)
    && equal('reviewPaths' in a ? a.reviewPaths : undefined, 'reviewPaths' in b ? b.reviewPaths : undefined)
    && ('kind' in a ? a.kind : undefined) === ('kind' in b ? b.kind : undefined);
}

/** @param {Conflict|undefined} previous @param {Conflict} next */
function sameUnit(previous, next) {
  return previous?.id === next.id && equal(previous.paths, next.paths) && previous.invariant === next.invariant
    && equal(previous.base, next.base) && equal(previous.local, next.local) && equal(previous.remote, next.remote)
    && previous.error?.message === next.error?.message;
}

/** @param {StructureIntent} intent @param {Current['structure']} remote @param {Map<string, Choice>} choices */
function compareStructure(intent, remote, choices) {
  const local = intent.local;
  const base = intent.base.value;
  const stored = remote.value;
  const choice = choices.get(STRUCTURE_UNIT);
  const conflict = !equal(local, stored) && !equal(local, base) && !equal(stored, base);
  const value = conflict ? (choice === 'local' ? local : stored) : equal(local, base) ? stored : local;
  return { value, conflicts: conflict ? [{ id: STRUCTURE_UNIT, paths: STRUCTURE_PATH, base, local, remote: stored, choice }] : [],
    changes: [], valid: !conflict || choice !== undefined };
}

/** @param {Entry} entry @param {Entry|undefined} previous */
function compareEntry(entry, previous) {
  if (!entry.compare) return;
  const { compare, choices, evidence } = entry;
  let result = compare(choices);
  // A choice can reveal a later invariant, including an expanded group that
  // replaces an earlier one. Replay only choices whose evidence is still visible
  // at the corresponding stage of the new comparison.
  if (previous) for (;;) {
    const next = result.conflicts.find(unit => !choices.has(unit.id)
      && previous.choices.has(unit.id) && sameUnit(previous.evidence.get(unit.id), unit));
    if (!next) break;
    choices.set(next.id, previous.choices.get(next.id));
    evidence.set(next.id, next);
    result = compare(choices);
  }
  entry.result = result;
}

/** @param {Entry} entry @returns {PublishedHistory} */
function historyFor(entry) {
  if (entry.mode === 'snapshot') return { kind: 'snapshot' };
  const before = /** @type {Record<string, any>|null} */ (entry.remoteValue);
  if (entry.mode !== 'inverse' || entry.moduleId !== 'worksheet' || !before) return { kind: 'remote' };
  const { sheets, activeSheetId, sheetCounter } = before;
  const after = entry.result.value;
  const ids = (collection) => Array.isArray(collection) ? collection.map(sheet => sheet?.id) : [];
  const sheetIds = ids(sheets);
  if (!equal(sheetIds, ids(after.sheets)) || sheetCounter !== after.sheetCounter
      || new Set(sheetIds).size !== sheetIds.length || sheetIds.some(id => !id)) {
    return { kind: 'inverse', commands: [{ type: 'restoreMergedSheetCollection', sheets, sheetCounter,
      activeSheetId: sheetIds.includes(activeSheetId) ? activeSheetId : sheetIds[0] }] };
  }
  return { kind: 'inverse', commands: sheets.flatMap((sheet, index) => equal(sheet, after.sheets[index])
    ? [] : [{ type: 'restoreMergedSheet', id: sheet.id, sheet }]) };
}

/**
 * Coordinate Store invalidation and interactive three-way resolution. A single
 * queue per project serializes comparisons, receipts and dialog confirmation.
 * @param {{stateManager: import('../state-manager.js').StateManager,
 *   instances: import('../instances.js').InstancesService, moduleRegistry: any, eventBus: any}} deps
 */
export function createProjectMerge({ stateManager, instances, moduleRegistry, eventBus }) {
  /** @type {Map<string, Flow>} */
  const flows = new Map();
  /** @type {Map<string, Promise<void>>} */
  const queues = new Map();
  /** @type {Map<string, Promise<void>>} */
  const confirmations = new Map();

  /** @param {string} projectId @returns {Scope|null} */
  function scopeOf(projectId) {
    const incarnation = stateManager.getProjectIncarnation();
    if (stateManager.getActiveProjectId() !== projectId || !incarnation) return null;
    return { projectId, incarnation, epoch: stateManager.getProjectEpoch() };
  }

  /** @param {Scope} scope */
  function inScope({ projectId, incarnation, epoch }) {
    return stateManager.getActiveProjectId() === projectId && stateManager.getProjectIncarnation() === incarnation
      && stateManager.getProjectEpoch() === epoch;
  }

  /** @param {Scope} scope @param {(flow:Flow) => Promise<void>} action */
  function serialize(scope, action) {
    const { projectId, incarnation } = scope;
    const run = (queues.get(projectId) ?? Promise.resolve()).then(async () => {
      if (!inScope(scope)) return;
      let flow = flows.get(projectId);
      if (flow?.scope.incarnation !== incarnation) {
        flow = { scope, entries: new Map(), saving: false, deleted: false, displayed: false, error: null, pending: null };
        flows.set(projectId, flow);
      }
      flow.scope = scope;
      try {
        await action(flow);
      } catch (error) {
        if (!inScope(scope)) return;
        if (!flow.entries.size) throw error;
        flow.displayed = true;
        update(flow, 'unavailable');
      } finally {
        if (!flow.entries.size && !flow.pending) flows.delete(projectId);
      }
    });
    const tail = run.catch(() => {});
    queues.set(projectId, tail);
    void tail.then(() => { if (queues.get(projectId) === tail) queues.delete(projectId); });
    return run;
  }

  /** @param {Flow} flow @param {ProjectConflict['error']} [error] */
  function update(flow, error = null) {
    flow.error = error;
    const { projectId } = flow.scope;
    if (inScope(flow.scope) || !flow.displayed && stateManager.getActiveProjectId() === projectId) {
      eventBus.emit('project:conflict', { projectId });
    }
  }

  /** @param {Flow} flow */
  function ready(flow) {
    return flow.entries.size > 0 && !flow.deleted && [...flow.entries.values()].every(entry =>
      !entry.deleted && entry.result?.valid && (!entry.readOnly || equal(entry.result.value, entry.remoteValue)));
  }

  /** @param {string} projectId */
  function hasConflict(projectId) { return flows.get(projectId)?.displayed === true; }

  /** @param {string} projectId @returns {ProjectConflict|null} */
  function getConflict(projectId) {
    const flow = flows.get(projectId);
    if (!flow?.displayed) return null;
    const scope = scopeOf(projectId);
    if (scope && scope.incarnation !== flow.scope.incarnation) return null;
    return { entries: new Map([...flow.entries].map(([key, { intent, moduleId, result, choices, remote, remoteRevision, deleted }]) =>
      [key, deepFreeze({ intent, moduleId, result, choices: new Map(choices), remote, remoteRevision, deleted })])),
      canConfirm: !flow.saving && (Boolean(flow.pending) || ready(flow)), saving: flow.saving, error: flow.error, deleted: flow.deleted };
  }

  function captureInputs() { stateManager.captureAgentDraft(() => stateManager.flushPendingWork()); }

  /** @param {string} projectId @param {string} key */
  function currentIntent(projectId, key) {
    return key === STRUCTURE ? stateManager.getStructureIntent(projectId) : stateManager.getInteractiveIntent(projectId, key);
  }

  /** @param {string} key */
  function generationOf(key) { return stateManager.getAgentDraft(key === STRUCTURE ? undefined : key); }

  /** @param {Flow} flow @param {Current|null} current @param {Current|null} base
   * @param {Intent} intent @param {object|undefined} generation @param {Entry|undefined} previous
   */
  async function prepareEntry(flow, current, base, intent, generation, previous) {
    const key = keyOf(intent);
    const instance = 'instanceId' in intent;
    const remote = (instance ? current?.instances.get(key) : current?.structure) ?? null;
    const moduleId = instance ? instanceModuleIds(current?.structure.value.phases ?? {}).get(key)
      ?? previous?.moduleId ?? instanceModuleIds(base?.structure.value.phases ?? {}).get(key) ?? null : null;
    /** @type {Entry} */
    const entry = { intent, remote, moduleId, generation, remoteRevision: remote?.revision ?? null,
      remoteValue: remote?.value ?? null,
      deleted: !remote, readOnly: current?.writable === false,
      result: null, choices: new Map(), evidence: new Map(), compare: null, rebase: null, record: null, viewKeys: [], mode: null };
    if (!remote) return entry;
    if (!instance) {
      entry.compare = choices => compareStructure(intent, /** @type {Current['structure']} */ (remote), choices);
    } else {
      const loaded = moduleId && await moduleRegistry.loadModule(moduleId);
      if (!inScope(flow.scope)) return entry;
      const Model = loaded?.Model;
      if (!Model) throw new Error('Project merge Model unavailable');
      const context = activeContext(stateManager);
      // Adopt saved values as a mounted instance would. The draft already uses
      // the current schema and must still pass strict candidate validation.
      const adopt = value => value === null ? new Model(context).toJSON()
        : /** @type {any} */ (loadModel(Model, value, context)).toJSON();
      const modelBase = adopt(intent.base.value);
      const modelRemote = equal(remote.value, intent.base.value) ? modelBase : adopt(remote.value);
      entry.remoteValue = modelRemote;
      entry.viewKeys = Object.keys(Model.schema.view ?? {});
      entry.mode = loaded.historyOptions?.mode ?? null;
      entry.record = instances.getRunModelRecord(key) ?? await instances.ensureModel(key);
      const model = { moduleId, Model, context };
      entry.compare = choices => mergeContent({ ...model, base: modelBase, local: intent.local ?? modelBase,
        remote: modelRemote, choices, reviewPaths: intent.reviewPaths });
      entry.rebase = (submitted, local, accepted) => local === null ? { value: null, overlaps: [] }
        : applyContentDelta({ moduleId, Model, base: submitted === remote.value ? modelRemote : submitted ?? modelBase, local,
          remote: accepted === remote.value ? modelRemote : accepted ?? modelRemote });
    }
    return entry;
  }

  /** Compare at most once against a stable local generation and confirmed snapshot.
   * @param {Flow} flow @param {Notice} notice @param {Intent} [requested]
   */
  async function refresh(flow, notice, requested) {
    const { scope } = flow;
    const { projectId, incarnation } = scope;
    for (;;) {
      if (!inScope(scope)) return null;
      const base = stateManager.getProjectMergeBase(projectId);
      /** @type {string[]|undefined} */
      let selection = base && !notice.structureChanged && notice.instanceIds?.length
        ? [...new Set([...notice.instanceIds, ...[...flow.entries.keys()].filter(key => key !== STRUCTURE)])] : undefined;
      let snapshot = await stateManager.readRevisionedProject(projectId, selection ? { instanceIds: selection } : undefined);
      if (selection && (snapshot.status !== 'current' || snapshot.incarnation !== incarnation
          || snapshot.structure.revision !== base.structure.revision || snapshot.writable !== base.writable)) {
        selection = undefined;
        snapshot = await stateManager.readRevisionedProject(projectId);
      }
      if (!inScope(scope)) return null;
      captureInputs();
      const current = snapshot.status === 'current' && snapshot.incarnation === incarnation ? snapshot : null;
      const keys = new Set([STRUCTURE, ...flow.entries.keys(), ...(selection ?? [
        ...base?.instances.keys() ?? [], ...current?.instances.keys() ?? [],
        ...stateManager.getMergeDraftInstanceIds?.(projectId) ?? [],
      ])]);
      if (requested) keys.add(keyOf(requested));
      const proposedStructure = stateManager.getStructureIntent(projectId);
      const proposedMembers = instanceModuleIds(proposedStructure?.local.phases ?? {});
      const originalMembers = instanceModuleIds(proposedStructure?.base.value.phases ?? {});
      for (const id of proposedMembers.keys()) if (!originalMembers.has(id)) keys.add(id);

      /** @type {Map<string, Entry>} */
      const entries = new Map();
      /** @type {Map<string, object|undefined>} */
      const generations = new Map();
      for (const key of keys) {
        const previous = flow.entries.get(key);
        const generation = generationOf(key);
        generations.set(key, generation);
        const staged = currentIntent(projectId, key);
        const supplied = requested && keyOf(requested) === key ? requested : null;
        const detached = generation === undefined && previous?.generation === undefined;
        const intent = supplied && staged && sameIntent(supplied, staged) ? supplied
          : staged ?? (detached ? previous?.intent ?? (!base ? supplied : null) : null);
        if (!intent || intent.incarnation !== incarnation) continue;
        // A new local member first belongs to the structural transaction.
        if (current && 'instanceId' in intent && intent.base.revision === null
            && !current.instances.has(key) && proposedMembers.has(key) && !originalMembers.has(key)) continue;
        if ('instanceId' in intent && intent.local === null && originalMembers.has(key) && !proposedMembers.has(key)) continue;
        const remote = key === STRUCTURE ? current?.structure : current?.instances.get(key);
        if (!supplied && !previous && !generation?.contested && remote?.revision === intent.base.revision && current.writable) continue;
        entries.set(key, await prepareEntry(flow, current, base, intent, generation, previous));
        if (!inScope(scope)) return null;
      }
      captureInputs();
      if ([...generations].some(([key, generation]) => generationOf(key) !== generation)) continue;
      if (base !== stateManager.getProjectMergeBase(projectId)) continue;

      // A user can choose in the displayed comparison while another Model
      // loads. Replay the current evidence synchronously before replacing it.
      for (const [key, entry] of entries) compareEntry(entry, flow.entries.get(key));
      const wasDisplayed = flow.displayed;
      flow.entries = entries;
      flow.deleted = !current;
      flow.displayed = entries.size > 0 && (wasDisplayed || !ready(flow) || Boolean(flow.pending));
      if (!stateManager.publishMergeSnapshot(base, snapshot, selection)) continue;
      if (wasDisplayed || flow.displayed) update(flow, flow.error);
      return snapshot;
    }
  }

  /** @param {Flow} flow @param {Map<string, Entry>} entries */
  function canSend(flow, entries) {
    if (!inScope(flow.scope)) return false;
    captureInputs();
    return [...entries].every(([key, entry]) => generationOf(key) === entry.generation
      && (!entry.record || instances.hasRunModel(key, entry.record)));
  }

  /** @param {Flow} flow @param {Entry} entry @param {string} key @param {Receipt|null} receipt
   * @param {Scope} receiptScope @param {Current} [latest]
   */
  function publishEntry(flow, entry, key, receipt, receiptScope, latest) {
    const { projectId, incarnation, epoch } = flow.scope;
    const { intent, remote, record, result, viewKeys } = entry;
    if (key === STRUCTURE) {
      return stateManager.publishRevisionedStructure({ projectId, incarnation,
        structure: { revision: receipt?.structureRevision ?? remote.revision,
          value: /** @type {Current['structure']['value']} */ (result.value) },
        writable: latest?.writable ?? !entry.readOnly, added: latest?.instances, intent: /** @type {StructureIntent} */ (intent) });
    }
    const before = remote.value;
    const revision = receipt?.instanceRevisions.get(key) ?? remote.revision;
    const saved = receipt ? committedInstanceValue(result.value, viewKeys, receipt, key) : before;
    const confirmed = latest?.instances.get(key);
    const newerView = confirmed?.revision === revision && viewKeys.some(key => !equal(confirmed.value?.[key], saved?.[key]));
    const after = newerView ? confirmed.value : saved;
    const history = receipt && inScope(receiptScope) ? historyFor(entry) : /** @type {const} */ ({ kind: 'remote' });
    const change = { projectId, incarnation, instanceId: key, revision, intent: /** @type {InteractiveIntent} */ (intent) };
    if (!record || !inScope(receiptScope)) {
      return stateManager.publishRevisionedInstance({ ...change, value: after, preserveDraft: true });
    }
    const published = instances.publishCommitted({ ...change, epoch, record, beforeRevision: remote.revision, before, after, history });
    if (published) eventBus.emit('data:changed', `module:${key}`);
    return published;
  }

  /** @param {Flow} flow @param {Submission} pending @param {Receipt} receipt */
  async function finishReceipt(flow, pending, receipt) {
    pending.receipt = receipt;
    const { scope } = flow;
    const { projectId } = scope;
    const base = stateManager.getProjectMergeBase(projectId);
    const latest = await stateManager.readRevisionedProject(projectId);
    if (!inScope(scope)) return false;
    if (base !== stateManager.getProjectMergeBase(projectId)) return finishReceipt(flow, pending, receipt);
    captureInputs();
    const current = latest.status === 'current' && latest.incarnation === scope.incarnation ? latest : null;
    const { entries, request } = pending;
    /** @type {MergeAcknowledgement[]} */
    const acknowledgements = [];
    // A receipt acknowledges the submitted generation even when a later
    // Store revision has already replaced it. Only a current receipt can
    // publish a History boundary or supply the visible Model.
    for (const [key, entry] of entries) {
      if (!inScope(scope)) return false;
      const structural = key === STRUCTURE;
      const committed = structural ? Boolean(request.structure) : receipt.instanceRevisions.has(key);
      const expected = committed ? (structural ? receipt.structureRevision : receipt.instanceRevisions.get(key))
        : entry.remoteRevision;
      const observed = structural ? current?.structure.revision : current?.instances.get(key)?.revision;
      const matches = expected === observed;
      if (matches) {
        const published = publishEntry(flow, entry, key, committed ? receipt : null, pending.scope, current);
        if (published || !generationOf(key)) flow.entries.delete(key);
      }

      if (structural && (committed || receipt.structureRevision === expected)) {
        const intent = /** @type {StructureIntent} */ (entry.intent);
        const value = /** @type {Current['structure']['value']} */ (entry.result.value);
        acknowledgements.push({ kind: 'structure', intent, state: { revision: expected, value },
          initialized: receipt.instanceRevisions });
      } else if (!structural && (committed || request.expectedInstances?.get(key) === expected)) {
        const intent = /** @type {InteractiveIntent} */ (entry.intent);
        const value = committed ? committedInstanceValue(entry.result.value, entry.viewKeys, receipt, key) : entry.remote.value;
        acknowledgements.push({ kind: 'instance', intent, state: { revision: expected, value }, rebase: entry.rebase });
      }
    }
    if (!inScope(scope)) return false;
    stateManager.publishMergeSnapshot(stateManager.getProjectMergeBase(projectId), latest, undefined, acknowledgements);
    flow.pending = null;
    return true;
  }

  /** @param {Submission} pending @param {CommitOutcome|null|undefined} candidate @returns {candidate is Receipt} */
  function matchesReceipt({ request }, candidate) {
    return candidate?.status === 'committed' && candidate.operationId === request.operationId
      && typeof candidate.structureRevision === 'string'
      && request.instances.every(change => typeof candidate.instanceRevisions.get(change.instanceId) === 'string');
  }

  /** @param {Flow} flow */
  async function recoverReceipt(flow) {
    const pending = flow.pending;
    if (!pending) return true;
    const { projectId, incarnation, operationId } = pending.request;
    const receipt = pending.receipt ?? await stateManager.readCommitOutcome(projectId, incarnation, operationId);
    if (!inScope(flow.scope)) return false;
    if (matchesReceipt(pending, receipt)) return finishReceipt(flow, pending, receipt);
    if (receipt === null) flow.pending = null;
    update(flow, 'unconfirmed');
    return receipt === null;
  }

  /** @param {Flow} flow @param {Notice} notice @param {boolean} confirm @param {Intent} [requested] */
  async function reconcile(flow, notice, confirm, requested) {
    const receiptSettled = !flow.pending || await recoverReceipt(flow);
    if (!await refresh(flow, notice, requested) || !receiptSettled) return;
    if (flow.displayed && !confirm || !ready(flow)) {
      if (!flow.displayed) void stateManager.resumeMergeWrites?.(flow.scope.projectId);
      return;
    }
    if (confirm) {
      flow.saving = true;
      update(flow);
    }
    try {
      let previousRequest;
      while (ready(flow) && inScope(flow.scope)) {
        const { scope, entries } = flow;
        /** @type {CommitRequest} */
        const request = { projectId: scope.projectId, incarnation: scope.incarnation, operationId: uid(), instances: [] };
        for (const [key, entry] of entries) {
          const value = entry.result.value;
          if (equal(value, entry.remoteValue)) continue;
          if (key === STRUCTURE) {
            request.structure = { expectedRevision: entry.remoteRevision,
              value: /** @type {Current['structure']['value']} */ (value) };
          } else {
            request.instances.push({ instanceId: key, expectedRevision: entry.remoteRevision, value,
              view: { keys: entry.viewKeys, changed: {}, removed: [] } });
          }
        }
        if (!canSend(flow, entries)) {
          if (!await refresh(flow, notice) || flow.displayed && !confirm) return;
          continue;
        }
        if (!request.structure && !request.instances.length) {
          for (const [key, entry] of entries) {
            if (publishEntry(flow, entry, key, null, scope) || !generationOf(key)) entries.delete(key);
          }
          if (entries.has(STRUCTURE) || [...entries].some(([key, entry]) => generationOf(key) === entry.generation)) {
            flow.displayed = true;
            update(flow, 'unavailable');
            return;
          }
          await refresh(flow, notice);
          break;
        }
        const sent = new Set(request.instances.map(change => change.instanceId));
        request.expectedInstances = new Map([...entries].filter(([key, entry]) =>
          key !== STRUCTURE && !sent.has(key) && entry.remoteRevision !== null)
          .map(([key, entry]) => [key, entry.remoteRevision]));
        if (previousRequest && equal(previousRequest.structure, request.structure)
            && equal(previousRequest.instances, request.instances)
            && equal([...previousRequest.expectedInstances], [...request.expectedInstances])) {
          flow.displayed = true;
          update(flow, 'unavailable');
          return;
        }
        previousRequest = request;
        /** @type {Submission} */
        const pending = { request, scope, entries: new Map(entries) };
        flow.pending = pending;
        /** @type {CommitOutcome} */
        let outcome;
        try {
          outcome = await stateManager.commitProject(request, () => canSend(flow, entries) ? null : 'cancelled');
        } catch {
          outcome = { status: 'unconfirmed' };
        }
        if (matchesReceipt(pending, outcome)) pending.receipt = outcome;
        if (!inScope(scope)) {
          if (!pending.receipt && outcome.status !== 'unconfirmed' && outcome.status !== 'committed'
              && !(outcome.status === 'conflict' && outcome.aborted)) flow.pending = null;
          return;
        }
        if (pending.receipt) {
          if (!await finishReceipt(flow, pending, pending.receipt) || !await refresh(flow, notice)) return;
          if (!flow.displayed && ready(flow)) continue;
          break;
        }
        if (outcome.status === 'unconfirmed' || outcome.status === 'committed' || outcome.status === 'conflict' && outcome.aborted) {
          flow.displayed = true;
          if (await recoverReceipt(flow)) await refresh(flow, notice);
          return;
        }
        flow.pending = null;
        if (outcome.status === 'read_only') {
          flow.displayed = true;
          await refresh(flow, notice);
          update(flow, 'read_only');
          return;
        }
        if (!await refresh(flow, notice) || flow.displayed && !confirm) return;
      }
      if (flow.displayed) {
        flow.displayed = flow.entries.size > 0;
        update(flow);
      }
      if (!flow.displayed) void stateManager.resumeMergeWrites?.(flow.scope.projectId);
    } finally {
      if (flow.saving) {
        flow.saving = false;
        update(flow, flow.error);
      }
    }
  }

  /** @param {Notice} notice */
  async function onStoreChange(notice) {
    const scope = scopeOf(notice.projectId);
    if (scope) await serialize(scope, flow => reconcile(flow, notice, false));
  }

  /** @param {Intent} intent */
  async function resolve(intent) {
    const scope = scopeOf(intent.projectId);
    if (scope?.incarnation !== intent.incarnation) return;
    const key = keyOf(intent);
    await serialize(scope, flow => reconcile(flow, { projectId: scope.projectId,
      instanceIds: key === STRUCTURE ? undefined : [key], structureChanged: key === STRUCTURE }, false, intent));
  }

  /** @param {string} projectId @param {string} entryId @param {string} unitId @param {Choice} choice */
  function choose(projectId, entryId, unitId, choice) {
    const flow = flows.get(projectId);
    if (!flow?.displayed || flow.saving || flow.pending || !inScope(flow.scope)) return;
    const entry = flow.entries.get(entryId);
    const conflict = entry?.result?.conflicts.find(unit => unit.id === unitId);
    if (!conflict || (choice !== 'local' && choice !== 'remote')) return;
    entry.choices.set(unitId, choice);
    entry.evidence.set(unitId, conflict);
    entry.result = entry.compare(entry.choices);
    update(flow);
  }

  /** @param {string} projectId */
  async function confirm(projectId) {
    const underway = confirmations.get(projectId);
    if (underway) return underway;
    const scope = scopeOf(projectId);
    if (!scope || !flows.get(projectId)?.displayed) return;
    const confirmation = serialize(scope, async flow => {
      if (flow.displayed) await reconcile(flow, { projectId, structureChanged: true }, true);
    });
    confirmations.set(projectId, confirmation);
    try { await confirmation; }
    finally { confirmations.delete(projectId); }
  }

  /** @param {string} projectId */
  async function discard(projectId) {
    const scope = scopeOf(projectId);
    if (!scope || !hasConflict(projectId)) return;
    await serialize(scope, async flow => {
      if (flow.pending && !await recoverReceipt(flow)) return;
      const snapshot = await refresh(flow, { projectId, structureChanged: true });
      if (!snapshot) return;
      if (!stateManager.discardMergeIntents(snapshot, [...flow.entries.values()].map(entry => entry.intent))) return;
      const kept = [...flow.entries.keys(), ...stateManager.getMergeDraftInstanceIds?.(projectId) ?? []];
      if (inScope(scope) && kept.some(key => generationOf(key))) {
        await refresh(flow, { projectId, structureChanged: true });
        if (flow.entries.size) return;
      }
      flow.entries.clear();
      flow.displayed = false;
      update(flow);
      void stateManager.resumeMergeWrites?.(projectId);
    });
  }

  return { onStoreChange, resolveInteractive: resolve, resolveStructure: resolve, hasConflict, getConflict, choose, confirm, discard };
}
