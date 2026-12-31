import { cloneState, sameState } from '../plain-state.js';
import { instanceModuleIds } from '../redact.js';
import { uid } from '../uid.js';
import { committedInstanceValue } from './storage-adapter.js';

/** @typedef {import('./storage-adapter.js').StorageAdapter} StorageAdapter */
/** @typedef {import('./storage-adapter.js').ProjectStructure} ProjectStructure */
/** @typedef {import('./storage-adapter.js').CommitRequest} CommitRequest */
/** @typedef {import('./storage-adapter.js').CommitOutcome} CommitOutcome */
/** @typedef {import('./storage-adapter.js').RevisionedProject} RevisionedProject */
/** @typedef {Extract<RevisionedProject, {status: 'current'}>} CurrentProject */
/** @typedef {{ revision: string|null, value: object|null }} InstanceBase */
/** @typedef {{ revision: string, value: ProjectStructure }} StructureBase */
/** @typedef {{ projectId: string, incarnation: string, instanceId: string, base: InstanceBase, local: object|null,
 *   kind: 'edit'|'undo'|'redo', reviewPaths?: string[][] }} InteractiveIntent */
/** @typedef {{ projectId: string, incarnation: string, base: StructureBase, local: ProjectStructure }} StructureIntent */
/** @typedef {(submitted: object|null, local: object|null, accepted: object|null) =>
 *   { value: object|null, overlaps: string[][] }} RebaseMergedDraft */
/** @typedef {
 *  {kind: 'structure', intent: StructureIntent, state: StructureBase, initialized: ReadonlyMap<string,string>}
 *  | {kind: 'instance', intent: InteractiveIntent, state: InstanceBase, rebase: RebaseMergedDraft|null}
 * } MergeAcknowledgement */
/** @typedef {{ onStoreChange: (notice: import('./storage-adapter.js').StoreNotice) => Promise<void>, resolveInteractive: (intent: InteractiveIntent) => Promise<void>, resolveStructure?: (intent: StructureIntent) => Promise<void>, hasConflict?: (projectId: string) => boolean }} ProjectMerge */
/** @template T,B @typedef {{ local: T, base: B, contested?: boolean, viewed?: boolean }} Draft */
/** @typedef {{
 *   kind: 'undo'|'redo', inScope: () => boolean, current: () => boolean, capture: () => void,
 *   unavailable: (expose: () => void) => boolean,
 *   confirm: (outcome: Extract<CommitOutcome, {status: 'committed'}>, publish: () => void) => void,
 * }} HistoryWrite */
/** @typedef {Draft<object|null, InstanceBase> & {kind?: InteractiveIntent['kind'], history?: HistoryWrite,
 *   hidden?: boolean, mergeView?: boolean, offered?: boolean, rebase?: RebaseMergedDraft, overlaps?: Map<string,string[]>,
 *   resolution?: Pick<InteractiveIntent, 'local'|'kind'>}} InstanceDraft */
/** @typedef {Draft<ProjectStructure, StructureBase>} StructureDraft */
/** @typedef {{ request: CommitRequest, structure: StructureDraft|null, instances: Map<string, InstanceDraft>, confirmed: CurrentProject }} Batch */
/** @typedef {'changed'|'deleted'} StorageConflict */
/** @typedef {import('./storage-adapter.js').ExpectedProject} ExpectedProject */
/** @typedef {{ order: number, batch: Batch, outcome: Extract<CommitOutcome, {status: 'committed'}> }} DraftReceipt */

const NO_INSTANCE = { revision: null, value: null };

/** @param {object|null} value @param {string[]} keys */
function withoutView(value, keys) {
  if (value === null) return null;
  const content = { ...value };
  for (const key of keys) delete content[key];
  return content;
}

/** @param {string[]} keys @param {object|null} base @param {object|null} local */
function changedView(keys, base, local) {
  const has = (value, key) => Object.hasOwn(value ?? {}, key);
  return {
    keys,
    changed: Object.fromEntries(keys.filter(key => has(local, key)
      && (!has(base, key) || !sameState(base[key], local[key]))).map(key => [key, local[key]])),
    removed: keys.filter(key => has(base, key) && !has(local, key)),
  };
}

/** @param {object} target @param {ReturnType<typeof changedView>} view */
function applyView(target, { changed, removed }) {
  const value = { ...target, ...changed };
  for (const key of removed) delete value[key];
  return value;
}

/**
 * Discard overlap evidence covered by a receipt and retain later input.
 * A path value identifies the generation that introduced that overlap.
 * @param {Map<string,string[]>|undefined} previous @param {string[][]} incoming
 * @param {Map<string,string[]>} [acknowledged]
 */
function keepOverlaps(previous, incoming, acknowledged) {
  const overlaps = new Map(previous);
  for (const [key, path] of acknowledged ?? []) if (overlaps.get(key) === path) overlaps.delete(key);
  for (const path of incoming) overlaps.set(JSON.stringify(path), path);
  return overlaps;
}

/**
 * Confirmed store snapshot and independently visible edits of one project
 * incarnation. Each draft object identifies one generation.
 */
export class RevisionedSession {
  /**
   * @param {CurrentProject} snapshot
   * @param {StorageAdapter} adapter
   * @param {{
   *   viewKeys: (moduleId: string) => string[] | undefined,
   *   loadViewKeys: (moduleId: string) => Promise<void>,
   *   normalize: (value: ProjectStructure) => ProjectStructure,
   *   publish: (session: RevisionedSession, structureChanged: boolean, instanceIds: string[]) => void,
   *   status: () => void,
   *   confirmed: (session: RevisionedSession, revisions: Map<string, string>) => void,
   *   merge: () => ProjectMerge|null,
   *   blocked?: () => boolean,
   *   captureInputs?: () => void,
   * }} ports
   */
  constructor(snapshot, adapter, ports) {
    this.adapter = adapter;
    this.ports = ports;
    this.confirmed = snapshot;
    /** @type {Map<string, InstanceDraft>} */
    this.drafts = new Map();
    /** @type {WeakMap<InstanceDraft|StructureDraft, DraftReceipt>} */
    this._draftReceipts = new WeakMap();
    this._draftReceiptOrder = 0;
    /** @type {WeakMap<InteractiveIntent, InstanceDraft>} */
    this.intentDrafts = new WeakMap();
    /** @type {WeakMap<StructureIntent, {draft: StructureDraft, attached: Map<string, InstanceDraft>}>} */
    this.structureIntents = new WeakMap();
    /** @type {ProjectStructure|null} */
    this.mergeExportStructure = null;
    /** @type {Map<string, { generation: InstanceDraft, rebased: InstanceDraft }>} */
    this.viewRetries = new Map();
    /** @type {StructureDraft|null} */
    this.structureDraft = null;
    this.projection = ports.normalize(snapshot.structure.value);
    this.cache = new Map(Object.entries(snapshot.unassignedStates ?? {}));
    for (const [id, state] of snapshot.instances) if (state.value !== null) this.cache.set(id, state.value);
    /** @type {Batch|null} */
    this.pending = null;
    /** @type {Promise<void>|null} */
    this.writing = null;
    /** @type {Batch|null} */
    this.unloading = null;
    /** @type {StorageConflict|null} */
    this.lifecycleConflict = null;
    this.failing = false;
  }

  get projectId() { return this.confirmed.projectId; }
  get incarnation() { return this.confirmed.incarnation; }
  get hasDrafts() { return this.drafts.size > 0 || this.structureDraft !== null; }
  /** Whether a current draft generation has no transaction started on unload. */
  get hasUnsubmittedEdits() {
    if (this.structureDraft && this.structureDraft !== this.unloading?.structure) return true;
    for (const [id, draft] of this.drafts) if (draft !== this.unloading?.instances.get(id)) return true;
    return false;
  }

  get conflict() {
    if (this.lifecycleConflict) return this.lifecycleConflict;
    return this.structureDraft?.contested || [...this.drafts.values()].some(d => d.contested) ? 'changed' : null;
  }

  /**
   * Advance a captured import's Store expectation only by receipts for the
   * exact draft generations it captured. Unrelated Store revisions must keep
   * their original CAS preconditions, even if this session already saw them.
   * @param {ExpectedProject|undefined} expected
   * @param {StructureDraft|null|undefined} structureDraft
   * @param {Map<string, InstanceDraft>|undefined} drafts
   * @returns {ExpectedProject|null}
   */
  importExpectation(expected, structureDraft, drafts) {
    if (!expected || expected.incarnation !== this.incarnation || !drafts) return null;
    if (this.structureDraft && this.structureDraft !== structureDraft) return null;
    for (const [id, draft] of this.drafts) if (drafts.get(id) !== draft) return null;

    const settled = [];
    if (structureDraft && !this.structureDraft) settled.push(structureDraft);
    for (const [id, draft] of drafts) if (!this.drafts.has(id)) settled.push(draft);
    if (!settled.length) return expected;

    /** @type {Set<DraftReceipt>} */
    const receipts = new Set();
    for (const draft of settled) {
      const proof = this._draftReceipts.get(draft);
      if (!proof) return null;
      receipts.add(proof);
    }

    let { structureRevision } = expected;
    const instanceRevisions = new Map(expected.instanceRevisions);
    for (const { batch, outcome } of [...receipts].sort((a, b) => a.order - b.order)) {
      const { request } = batch;
      if (batch.structure && batch.structure !== structureDraft) return null;
      for (const [id, generation] of batch.instances) if (generation !== drafts.get(id)) return null;
      for (const change of request.instances) {
        if ((instanceRevisions.get(change.instanceId) ?? null) !== change.expectedRevision) return null;
      }
      if (request.structure) {
        if (request.structure.expectedRevision !== structureRevision) return null;
        const members = instanceModuleIds(request.structure.value.phases);
        for (const id of instanceRevisions.keys()) if (!members.has(id)) instanceRevisions.delete(id);
        structureRevision = outcome.structureRevision;
      } else if (outcome.structureRevision !== structureRevision) return null;
      for (const [id, revision] of outcome.instanceRevisions) instanceRevisions.set(id, revision);
    }
    return { ...expected, structureRevision, instanceRevisions };
  }

  /** @param {ProjectStructure} value */
  stageStructure(value) {
    if (sameState(this.structureDraft?.local ?? this.projection, value)) return;
    this.structureDraft = { base: this.structureDraft?.base ?? this.confirmed.structure,
      local: cloneState(value), contested: this.structureDraft?.contested };
  }

  /** @param {string} id @param {object|null} value */
  stageInstance(id, value) {
    const visible = this.cache.get(id) ?? null;
    if (sameState(visible, value)) return;
    const previous = this.drafts.get(id);
    // A deferred conflict is hidden behind the current Store view. A new edit
    // of that view starts from the confirmed value instead of the hidden move.
    const draft = previous?.hidden && previous.contested ? undefined : previous;
    if (draft?.rebase) {
      // The visible Model can still hold its last valid state while the
      // contested draft combines a receipt with edits the Model never loaded.
      const { value: content, overlaps } = draft.rebase(visible, value, draft.local);
      const local = content && value ? applyView(content, changedView(this._instanceViewKeys(id), visible, value)) : content;
      this.drafts.set(id, { ...draft, local, contested: true, resolution: undefined, mergeView: undefined,
        overlaps: keepOverlaps(draft.overlaps, overlaps) });
    } else {
      this.drafts.set(id, { base: draft?.base ?? this.confirmed.instances.get(id) ?? NO_INSTANCE,
        local: value, contested: draft?.contested, kind: draft?.hidden ? undefined : draft?.kind });
    }
    this._cache(id, value);
  }

  /** @param {string} id */
  _instanceViewKeys(id) {
    const moduleId = instanceModuleIds(this.confirmed.structure.value.phases).get(id);
    return this.ports.viewKeys(moduleId) ?? [];
  }

  /** Queue a candidate without moving the cache or the confirmed cursor.
   * @param {string} id @param {InstanceBase} base @param {object} value @param {HistoryWrite} history
   */
  stageHistoryStep(id, base, value, history) {
    this.drafts.set(id, { base, local: value, kind: history.kind, history, hidden: true });
    return this.flush();
  }

  /** @param {string} id @param {InstanceBase} base @param {object} value @param {'undo'|'redo'} kind */
  stageLocalHistory(id, base, value, kind) {
    const contested = this.drafts.get(id)?.contested;
    this.drafts.set(id, { base, local: value, kind, contested });
    this._cache(id, value);
    this.ports.status();
  }

  /** Keep a proposed History move associated with the contested edit it supersedes.
   * @param {InteractiveIntent} intent
   */
  rememberHistoryIntent(intent) {
    const draft = this.drafts.get(intent.instanceId);
    if (!draft?.contested || draft.base.revision !== intent.base.revision) return;
    draft.resolution = { local: cloneState(intent.local), kind: intent.kind };
    this.intentDrafts.set(intent, draft);
  }

  /** @param {string} id @param {object|null} value */
  _cache(id, value) {
    if (value === null) this.cache.delete(id);
    else this.cache.set(id, value);
  }

  /** @param {string} instanceId @returns {InteractiveIntent|null} */
  interactiveIntent(instanceId) {
    const draft = this.drafts.get(instanceId);
    if (!draft || draft.hidden && !draft.contested) return null;
    // Taking over the foreign state may retire the cursor. A hidden intent
    // belongs to the initiating record and view even after that takeover.
    if (draft.hidden && !draft.history?.inScope()) {
      this.drafts.delete(instanceId);
      this.ports.status();
      return null;
    }
    draft.viewed = true;
    const { projectId, incarnation } = this;
    const { local, kind = 'edit' } = draft.resolution ?? draft;
    const reviewPaths = draft.overlaps?.size ? cloneState([...draft.overlaps.values()]) : undefined;
    const intent = { projectId, incarnation, instanceId, base: cloneState(draft.base), local: cloneState(local), kind,
      ...(reviewPaths && { reviewPaths }) };
    this.intentDrafts.set(intent, draft);
    return intent;
  }

  /** @returns {StructureIntent|null} */
  structureIntent() {
    const draft = this.structureDraft;
    if (!draft) return null;
    draft.viewed = true;
    const { projectId, incarnation } = this;
    const intent = { projectId, incarnation, base: cloneState(draft.base), local: cloneState(draft.local) };
    const before = instanceModuleIds(draft.base.value.phases);
    const after = instanceModuleIds(draft.local.phases);
    const attached = new Map([...this.drafts].filter(([id, pending]) =>
      (!before.has(id) && after.has(id) && pending.base.revision === null)
      || (before.has(id) && !after.has(id) && pending.local === null)));
    this.structureIntents.set(intent, { draft, attached });
    return intent;
  }

  /** @param {StructureBase} structure @param {boolean} writable @param {boolean} [preserveDraft]
   * @param {CurrentProject['instances']} [added] @param {StructureIntent} [intent]
   */
  publishStructure(structure, writable, preserveDraft = false, added, intent) {
    const draft = this.structureDraft;
    const generation = intent && this.structureIntents.get(intent);
    const members = instanceModuleIds(structure.value.phases);
    if (intent ? generation?.draft === draft
      : (!preserveDraft && draft?.viewed) || sameState(draft?.local, structure.value)) this.structureDraft = null;
    if (generation && !this.structureDraft) this._discardAttachedDrafts(generation, members);

    const instances = new Map([...this.confirmed.instances].filter(([id]) => members.has(id)));
    for (const [id, state] of added ?? []) {
      if (!members.has(id) || instances.has(id)) continue;
      const confirmed = cloneState(state);
      instances.set(id, confirmed);
      const pending = this.drafts.get(id);
      if (pending?.base.revision === null && pending.local !== null) pending.base = confirmed;
    }
    this.accept({ ...this.confirmed, structure, writable, instances }, undefined, Boolean(draft && !this.structureDraft));
  }

  /** @param {string} id @param {import('./storage-adapter.js').RevisionedInstance} state
   * @param {{ preserveDraft?: boolean, intent?: InteractiveIntent, rebaseViewDraft?: boolean }} [options]
   */
  publishInstance(id, state, { preserveDraft = false, intent, rebaseViewDraft } = {}) {
    const draft = this.drafts.get(id);
    if (intent) this._acknowledgeMergedInstance(intent, state, state);
    else if (draft && (!preserveDraft && draft.viewed || sameState(draft.local, state.value))) this.drafts.delete(id);
    else if (rebaseViewDraft && draft?.local && !draft.contested && !draft.hidden && state.value) {
      const keys = this._instanceViewKeys(id);
      if (sameState(withoutView(draft.base.value, keys), withoutView(draft.local, keys))) {
        const local = applyView(state.value, changedView(keys, draft.base.value, draft.local));
        this.drafts.delete(id);
        this.viewRetries.delete(id);
        if (!sameState(local, state.value)) {
          this.drafts.set(id, { base: state, local, mergeView: true });
          this._cache(id, local);
        }
      }
    }
    this.accept({ ...this.confirmed, instances: new Map(this.confirmed.instances).set(id, state) });
  }

  /** @param {InteractiveIntent} intent @param {InstanceBase} accepted @param {InstanceBase|null} latest
   * @param {RebaseMergedDraft|null} [rebase]
   */
  _acknowledgeMergedInstance(intent, accepted, latest, rebase) {
    const id = intent.instanceId;
    const submitted = this.intentDrafts.get(intent);
    const draft = this.drafts.get(id);
    if (!submitted || !draft || submitted.base.revision !== intent.base.revision) return;
    const keys = this._instanceViewKeys(id);
    if (draft === submitted) {
      this.drafts.delete(id);
      this.viewRetries.delete(id);
      if (intent.kind !== 'edit' || !latest?.value || !draft.local) return;
      const local = applyView(latest.value, changedView(keys, draft.base.value, draft.local));
      if (!sameState(local, latest.value)) {
        this.drafts.set(id, { base: latest, local, mergeView: true, ...(rebase && { rebase }) });
        // Immediate Model publication adopts this cache. A superseded
        // receipt uses the last visible Model only as the input baseline.
        if (!rebase) this._cache(id, local);
      }
    } else if (rebase && draft.base === submitted.base) {
      // Only later edits descend from the acknowledged generation. Apply
      // their delta to the accepted state and keep its revision as the base.
      const { value: content, overlaps } = rebase(submitted.local, draft.local, accepted.value);
      const local = content && draft.local ? applyView(content, changedView(keys, draft.base.value, draft.local)) : content;
      this.drafts.set(id, { ...draft, base: accepted, local, contested: true, resolution: undefined, rebase,
        overlaps: keepOverlaps(draft.overlaps, overlaps, submitted.overlaps) });
      this.viewRetries.delete(id);
    }
  }

  /** Retire a known receipt's draft without publishing that receipt as the Store's current state.
   * @param {MergeAcknowledgement[]} acknowledgements
   * @param {RevisionedProject} snapshot
   */
  acknowledgeMergeReceipt(acknowledgements, snapshot) {
    const latest = snapshot.status === 'current' && snapshot.incarnation === this.incarnation ? snapshot : null;
    let structureChanged = false;
    for (const acknowledgement of acknowledgements) {
      if (acknowledgement.kind === 'instance') {
        const { intent, state, rebase } = acknowledgement;
        this._acknowledgeMergedInstance(intent, state, latest?.instances.get(intent.instanceId) ?? null, rebase);
        continue;
      }
      const { intent, state, initialized } = acknowledgement;
      const generation = this.structureIntents.get(intent);
      const current = this.structureDraft;
      if (!generation || !current || generation.draft.base.revision !== intent.base.revision) continue;
      if (generation.draft === current) {
        this.structureDraft = null;
        structureChanged = true;
        this._discardAttachedDrafts(generation, instanceModuleIds(state.value.phases));
      } else if (current.base === generation.draft.base) {
        current.base = state;
      }
      for (const id of generation.attached.keys()) {
        const revision = initialized.get(id);
        const draft = this.drafts.get(id);
        if (!revision || draft?.base.revision !== null) continue;
        draft.base = { revision, value: null };
        if (draft.local !== null && !latest?.instances.has(id)) this.mergeExportStructure ??= state.value;
      }
    }
    return structureChanged;
  }

  /** Remove only the local generations compared by the user.
   * @param {Array<InteractiveIntent|StructureIntent>} intents
   */
  discardMergeIntents(intents) {
    const priorStructure = this.structureDraft;
    for (const intent of intents) {
      if ('instanceId' in intent) {
        const id = intent.instanceId;
        if (this.intentDrafts.get(intent) !== this.drafts.get(id)) continue;
        this.drafts.delete(id);
        this.viewRetries.delete(id);
      } else {
        const generation = this.structureIntents.get(intent);
        if (!generation || generation.draft !== this.structureDraft) continue;
        this._discardAttachedDrafts(generation, new Map());
        this.structureDraft = null;
      }
    }
    return Boolean(priorStructure && !this.structureDraft);
  }

  /** @param {{draft: StructureDraft, attached: Map<string, InstanceDraft>}} generation @param {Map<string,string>} members */
  _discardAttachedDrafts({ draft, attached }, members) {
    for (const [id, compared] of attached) {
      const current = this.drafts.get(id);
      if (current === compared && (compared.local === null || !members.has(id))) {
        this.drafts.delete(id);
      } else if (current && !members.has(id) && current.local !== null) {
        this.mergeExportStructure ??= draft.local;
      }
    }
  }

  /** Preserve the module membership needed to import an exported removed edit.
   * @param {CurrentProject} snapshot
   */
  _rememberRemovedDrafts(snapshot) {
    const members = instanceModuleIds(snapshot.structure.value.phases);
    if (!this.mergeExportStructure && [...this.drafts].some(([id, draft]) =>
      draft.local !== null && this.confirmed.instances.has(id) && !members.has(id))) {
      this.mergeExportStructure = this.projection;
    }
    if (!this.hasDrafts) this.mergeExportStructure = null;
  }

  /** @param {RevisionedProject} snapshot @param {ProjectStructure} [alreadyVisible] @param {boolean} [forceStructure] */
  accept(snapshot, alreadyVisible, forceStructure = false) {
    if (snapshot.status === 'missing' || snapshot.incarnation !== this.incarnation) {
      this.lifecycleConflict = snapshot.status === 'missing' ? 'deleted' : 'changed';
      this.ports.status();
      return;
    }
    const before = this.confirmed;
    const metaChanged = before.structure.revision !== snapshot.structure.revision || before.writable !== snapshot.writable;
    this._rememberRemovedDrafts(snapshot);
    this.confirmed = snapshot;
    this.lifecycleConflict = null;
    if (metaChanged) this.projection = this.ports.normalize(snapshot.structure.value);
    const changed = [];
    for (const id of new Set([...this.cache.keys(), ...snapshot.instances.keys(), ...Object.keys(snapshot.unassignedStates ?? {})])) {
      const draft = this.drafts.get(id);
      if (draft && !(draft.hidden && draft.contested)) continue;
      const value = snapshot.instances.get(id)?.value ?? snapshot.unassignedStates?.[id] ?? null;
      if (this.cache.get(id) === value || sameState(this.cache.get(id) ?? null, value)) continue;
      this._cache(id, value);
      changed.push(id);
    }
    this.ports.publish(this, (metaChanged || forceStructure) && !this.structureDraft && !sameState(this.projection, alreadyVisible), changed);
    this.ports.status();
  }

  /**
   * Resolve the Model schema before committing a dormant module. An edit made
   * while a schema loads can bring in another module, so look again: without
   * its schema the batch could not be built, and the flush would end unsaved.
   */
  async _loadSchemas() {
    const requested = new Set();
    for (;;) {
      const members = instanceModuleIds((this.structureDraft?.local ?? this.confirmed.structure.value).phases);
      const missing = new Set([...this.drafts.keys()].map(id => members.get(id))
        .filter(id => id && !requested.has(id) && this.ports.viewKeys(id) === undefined));
      if (!missing.size) return;
      for (const id of missing) requested.add(id);
      await Promise.all([...missing].map(id => this.ports.loadViewKeys(id)));
    }
  }

  /** @param {string} id @param {InstanceDraft} draft @param {string} moduleId */
  _change(id, draft, moduleId) {
    const keys = this.ports.viewKeys(moduleId);
    if (keys === undefined) return null; // synchronous unload before a dormant schema loaded
    return { instanceId: id, expectedRevision: draft.base.revision, value: draft.local,
      view: keys.length ? changedView(keys, draft.base.value, draft.local) : undefined };
  }

  /** @returns {Batch|null} */
  _nextBatch() {
    if (this.lifecycleConflict || this.ports.blocked?.()) return null;
    const confirmed = this.confirmed;
    const membership = instanceModuleIds(confirmed.structure.value.phases);
    const structure = this.structureDraft?.contested ? null : this.structureDraft;
    const instances = new Map();
    const scope = { projectId: this.projectId, incarnation: this.incarnation };
    if (structure) {
      const proposed = instanceModuleIds(structure.local.phases);
      const changes = [];
      for (const [id, draft] of this.drafts) {
        const moduleId = proposed.get(id);
        if (!moduleId && membership.has(id) && draft.local === null) instances.set(id, draft);
        if (!moduleId || membership.has(id) || draft.contested || draft.base.revision !== null) continue;
        const change = this._change(id, draft, moduleId);
        if (!change) return null;
        instances.set(id, draft);
        changes.push(change);
      }
      return { confirmed, structure, instances, request: { ...scope, operationId: uid(),
        structure: { expectedRevision: structure.base.revision, value: structure.local }, instances: changes } };
    }
    for (const [id, draft] of this.drafts) {
      if (draft.contested || draft.base.revision === null && !membership.has(id)) continue;
      const moduleId = membership.get(id);
      // A stale member still makes a guarded request so removal is a conflict.
      const retry = this.viewRetries.get(id);
      const sending = retry?.generation === draft ? retry.rebased : draft;
      const change = moduleId ? this._change(id, sending, moduleId)
        : { instanceId: id, expectedRevision: draft.base.revision, value: draft.local };
      if (!change) continue;
      return { confirmed, structure: null, instances: new Map([[id, draft]]),
        request: { ...scope, operationId: uid(), instances: [change] } };
    }
    return null;
  }

  flush(interactive = true) {
    return this.writing ?? this._run(() => this._drain(new Set(), interactive));
  }

  /** @param {Set<InstanceDraft>} retriedView */
  async _drain(retriedView, interactive = true) {
    for (;;) {
      if (!this.pending) await this._loadSchemas();
      const recovering = this.pending !== null;
      const batch = this.pending ?? this._nextBatch();
      if (!batch) {
        if (interactive && await this._handoffDeferredHistory()) continue;
        return;
      }
      this.pending = batch;
      const { request } = batch;
      const history = this._historyDraft(batch);
      let receipt = null;
      if (recovering) {
        try { receipt = await this.adapter.readCommitOutcome(request.projectId, request.incarnation, request.operationId); }
        catch (error) {
          if (!history) throw error;
          receipt = undefined;
        }
      }
      if (receipt === undefined) {
        this._storageUnavailable(history);
        return;
      }
      if (!receipt && this.ports.blocked?.()) return;
      // On recovery, look up the exact operation first. If it never reached
      // the Store, only the currently visible generation should be submitted.
      if (!receipt && history && this.drafts.get(history.id) !== history.draft) {
        this.pending = null;
        this.failing = false;
        continue;
      }
      const guard = history?.draft.hidden ? () => {
        history.draft.history.capture();
        return this.drafts.get(history.id) === history.draft && history.draft.history.current() ? null : 'cancelled';
      } : undefined;
      let outcome = receipt;
      if (!outcome) {
        try {
          const refused = guard?.();
          outcome = refused ? { status: refused } : await this.adapter.commitProject(request, guard);
        } catch (error) {
          if (!history) throw error;
          outcome = { status: 'unconfirmed' };
        }
      }
      if (!await this._settle(batch, outcome, recovering, retriedView, interactive)) return;
    }
  }

  /** @param {Batch} batch */
  _historyDraft(batch) {
    if (batch.structure || batch.instances.size !== 1) return null;
    const [id, draft] = batch.instances.entries().next().value;
    return draft.history ? { id, draft } : null;
  }

  /** @param {ReturnType<RevisionedSession['_historyDraft']>} history */
  _storageUnavailable(history) {
    this.failing = true;
    history?.draft.history.capture();
    if (history?.draft.hidden && this.drafts.get(history.id) === history.draft) {
      history.draft.history.unavailable(() => {
        history.draft.hidden = false;
        this._cache(history.id, history.draft.local);
      });
    }
    return false;
  }

  /** @param {string} id @param {InstanceDraft} draft @param {ProjectMerge} merge */
  async _offerHistoryIntent(id, draft, merge) {
    const intent = this.interactiveIntent(id);
    if (!intent) return false;
    // The conflict coordinator acknowledges this exact generation on its
    // receipt. A simple handoff port owns the candidate as soon as it receives it.
    if (merge.hasConflict) draft.offered = true;
    else this.drafts.delete(id);
    try { await merge.resolveInteractive(intent); }
    catch (error) {
      draft.offered = false;
      if (!this.drafts.has(id) && draft.history?.inScope()) this.drafts.set(id, draft);
      throw error;
    }
    return true;
  }

  /** Hand off one History conflict that a noninteractive drain could not offer. */
  async _handoffDeferredHistory() {
    const merge = this.ports.merge();
    if (!merge) return false;
    for (const [id, draft] of this.drafts) {
      if (draft.hidden && draft.contested && !draft.offered && await this._offerHistoryIntent(id, draft, merge)) return true;
    }
    return false;
  }

  /** @param {Batch} batch */
  _canFlushHistorySync(batch) {
    const history = this._historyDraft(batch);
    return !history || !history.draft.hidden && this.drafts.get(history.id) === history.draft;
  }

  flushSync() {
    if (this.ports.blocked?.()) return;
    if (this.unloading) return;
    if (this.writing) {
      // The async path may still be awaiting the DB handle or a prior
      // transaction. Submit the same operation on this stack; its receipt
      // makes the two paths idempotent.
      const batch = this.pending ?? this._nextBatch();
      if (!batch || !this._canFlushHistorySync(batch)) return;
      this.pending = batch;
      this.unloading = batch;
      if (!this.adapter.commitProjectSync(batch.request, () => { this.unloading = null; })) {
        this.unloading = null;
        this.failing = true;
        this.ports.status();
      }
      return;
    }
    const batch = this.pending ?? this._nextBatch();
    if (!batch || !this._canFlushHistorySync(batch)) return;
    const recovering = this.pending !== null;
    this.pending = batch;
    this.unloading = batch;
    void this._run(async () => {
      /** @type {CommitOutcome} */
      const outcome = await new Promise(resolve => {
        if (!this.adapter.commitProjectSync(batch.request, resolve)) {
          this.unloading = null;
          this.failing = true;
          this.ports.status();
          resolve({ status: 'unconfirmed' });
        }
      });
      const retriedView = new Set();
      let settled;
      try {
        settled = await this._settle(batch, outcome, recovering, retriedView);
      } finally {
        this.unloading = null;
      }
      // If the user stayed, the regular drain handles the other drafts even
      // when the save timer fired while this transaction was still running.
      if (settled) await this._drain(retriedView);
    });
  }

  /** @param {Batch} batch @param {CommitOutcome} outcome @param {boolean} recovering @param {Set<InstanceDraft>} retriedView */
  async _settle(batch, outcome, recovering, retriedView, interactive = true) {
    const history = this._historyDraft(batch);
    const wrongReceipt = history && outcome.status === 'committed'
      && (outcome.operationId !== batch.request.operationId || !outcome.instanceRevisions.has(history.id));
    if (outcome.status === 'unconfirmed' || outcome.status === 'conflict' && outcome.aborted || wrongReceipt) {
      return this._storageUnavailable(history);
    }
    history?.draft.history.capture();
    if (history && outcome.status === 'cancelled') {
      this.pending = null;
      this.failing = false;
      if (this.drafts.get(history.id) === history.draft) {
        this.drafts.delete(history.id);
        this.accept(this.confirmed);
      }
      return true;
    }
    // A receipt can acknowledge an older write. A store update observed
    // during the write can also be older than or newer than this commit.
    let latest = null;
    if (recovering || outcome.status !== 'committed' || this.confirmed !== batch.confirmed) {
      try { latest = await this.adapter.readRevisionedProject(this.projectId); }
      catch (error) {
        if (!history) throw error;
        return this._storageUnavailable(history);
      }
    }
    if (latest) {
      this.ports.captureInputs?.();
      history?.draft.history.capture();
    }
    const rejected = history?.draft.hidden && outcome.status !== 'committed' && this.drafts.get(history.id) === history.draft;
    const handoff = rejected && (outcome.status === 'conflict' || outcome.status === 'missing') && history.draft.history.current();
    const removed = handoff && latest && (latest.status === 'missing' || latest.incarnation !== this.incarnation
      || !latest.instances.has(history.id));
    if (removed && this.ports.merge() && history.draft.history.inScope()) {
      // The Store removed the view itself. Keep the candidate now so the
      // resulting unmount cannot drop the only exportable local value.
      history.draft.hidden = false;
    }
    if (rejected) {
      if (handoff && (!interactive || this.ports.merge())) history.draft.contested = true;
      else this.drafts.delete(history.id);
    }
    const publish = () => this._finish(batch, outcome, latest);
    if (outcome.status === 'committed') {
      if (history) history.draft.history.confirm(outcome, publish);
      else publish();
      this.ports.confirmed(this, outcome.instanceRevisions);
    } else {
      publish();
      const merge = interactive && this.ports.merge();
      if (handoff && merge && (removed || history.draft.history.inScope())) {
        await this._offerHistoryIntent(history.id, history.draft, merge);
      }
      if (!rejected && !history?.draft.hidden) await this._contest(batch, latest, retriedView, interactive);
    }
    return true;
  }

  /** @param {() => Promise<void>} action */
  _run(action) {
    const job = action().catch(() => { this.failing = true; });
    this.writing = job.finally(() => {
      this.writing = null;
      this.ports.status();
    });
    return this.writing;
  }

  /** @param {Batch} batch @param {CommitOutcome} outcome @param {RevisionedProject|null} latest */
  _finish(batch, outcome, latest) {
    this.pending = null;
    this.failing = false;
    if (outcome.status !== 'committed') {
      if (latest) this.accept(latest);
      return;
    }
    const draftReceipt = { order: ++this._draftReceiptOrder, batch, outcome };
    if (batch.structure) this._draftReceipts.set(batch.structure, draftReceipt);
    for (const draft of batch.instances.values()) this._draftReceipts.set(draft, draftReceipt);

    const { request, confirmed } = batch;
    const prior = this.confirmed;
    const committed = new Map();
    const instances = new Map(prior.instances);
    const structure = request.structure && prior.structure.revision === confirmed.structure.revision
      ? { revision: outcome.structureRevision, value: request.structure.value } : prior.structure;
    if (structure !== prior.structure) {
      const members = instanceModuleIds(structure.value.phases);
      for (const id of instances.keys()) if (!members.has(id)) instances.delete(id);
    }
    const changes = new Map(request.instances.map(change => [change.instanceId, change]));
    for (const [id, revision] of outcome.instanceRevisions) {
      const change = changes.get(id);
      const value = change ? committedInstanceValue(change.value, change.view?.keys ?? [], outcome, id) : null;
      const state = { revision, value };
      committed.set(id, state);
      // Preserve a value observed while the commit was in flight.
      if (prior.instances.get(id) === confirmed.instances.get(id)) instances.set(id, state);
    }

    if (batch.structure && this.structureDraft === batch.structure) this.structureDraft = null;
    else if (batch.structure && this.structureDraft?.base === batch.structure.base) {
      this.structureDraft.base = { revision: outcome.structureRevision, value: batch.structure.local };
    }
    for (const [id, state] of committed) {
      const current = this.drafts.get(id);
      // A new instance can get its first model JSON while the structure
      // transaction is allocating its initially empty state.
      if (current?.base.revision === null && !batch.instances.has(id) && !confirmed.instances.has(id)) {
        current.base = state;
      }
    }
    for (const [id, saved] of batch.instances) {
      const current = this.drafts.get(id);
      if (current === saved) this.drafts.delete(id);
      else if (!saved.hidden && current?.base === saved.base && committed.has(id)) {
        const base = committed.get(id);
        const keys = changes.get(id)?.view?.keys ?? [];
        // An additional content edit after a view-only rebase still needs
        // to be compared with its original content revision.
        const combined = sameState(withoutView(base.value, keys), withoutView(saved.local, keys));
        const viewOnly = sameState(withoutView(current.local, keys), withoutView(saved.local, keys));
        if (combined || viewOnly) {
          current.base = base;
          if (keys.length && base.value && current.local) {
            const content = combined ? withoutView(current.local, keys) : withoutView(base.value, keys);
            const view = outcome.instanceViews.get(id);
            current.local = applyView({ ...content, ...view }, changedView(keys, saved.local, current.local));
            this._cache(id, current.local);
          }
        }
      }
    }
    const accepted = latest?.status === 'current' && latest.incarnation === this.incarnation ? latest
      : { ...prior, structure, instances };
    for (const id of batch.instances.keys()) this.viewRetries.delete(id);
    this.accept(accepted, batch.structure?.local);
    if (latest && latest !== accepted) this.accept(latest);
  }

  /** @param {Batch} batch @param {RevisionedProject|null} latest @param {Set<InstanceDraft>} retriedView */
  async _contest(batch, latest, retriedView, interactive) {
    const merge = interactive ? this.ports.merge() : null;
    if (batch.structure && this.structureDraft) {
      this.structureDraft.contested = true;
      if (merge?.resolveStructure) await merge.resolveStructure(this.structureIntent());
    }
    for (const [id, sent] of batch.instances) {
      const draft = this.drafts.get(id);
      if (!draft) continue;
      const stored = latest?.status === 'current' && latest.incarnation === this.incarnation && latest.writable
        ? latest.instances.get(id) : null;
      const view = batch.request.instances.find(change => change.instanceId === id)?.view;
      if (!batch.structure && view && stored?.value && draft.local && draft.base.value
          && !retriedView.has(draft) && sameState(withoutView(draft.base.value, view.keys), withoutView(draft.local, view.keys))) {
        retriedView.add(draft);
        const local = applyView(stored.value, changedView(view.keys, draft.base.value, draft.local));
        this.viewRetries.set(id, { generation: draft, rebased: { base: stored, local } });
        continue;
      }
      if (draft !== sent && draft.base !== sent.base) continue;
      this.viewRetries.delete(id);
      draft.contested = true;
      const intent = merge && this.interactiveIntent(id);
      if (intent) await merge.resolveInteractive(intent);
    }
  }
}
