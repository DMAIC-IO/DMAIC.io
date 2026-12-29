import { suite, test, assertDeepEqual, assertEqual } from '../../test-utils.js';
import { defineModel, number, text } from '../../../js/core/model.js';
import { createProjectMerge } from '../../../js/core/project-merge/coordinator.js';
import { State as CharterModel } from '../../../js/modules/project-charter/domain/model.js';
import { WorksheetModel } from '../../../js/modules/worksheet/domain/model.js';

const Model = defineModel({ fields: { title: text(), owner: text() }, view: { selection: text() } });
const saved = (title, owner = '', selection = '') => ({ ...new Model().toJSON(), title, owner, selection });
const structure = (name = 'Projekt') => ({
  projectMeta: { name }, phases: { define: [{ instanceId: 'module', moduleId: 'fixture' }] },
  phaseAchievement: {}, phaseAchievementHistory: {}, chartEdits: {}, dashboard: null, version: '1',
});
const draft = (local = saved('Lokal')) => ({
  projectId: 'p', incarnation: 'i', instanceId: 'module',
  base: { revision: 'r1', value: saved('Basis') }, local, kind: 'edit',
});

function barrier() {
  let pause, enter;
  const released = new Promise(resolve => { pause = resolve; });
  const entered = new Promise(resolve => { enter = resolve; });
  return { entered, release: pause, wait: () => { enter(); return released; } };
}

function fixture(intent = draft(), remote = saved('Fremd'), revision = 'r2', FixtureModel = Model, moduleId = 'fixture') {
  let confirmed = null;
  let activeProject = 'p';
  let epoch = 0;
  let activeIncarnation = 'i';
  const projectStructure = structure();
  projectStructure.phases.define[0].moduleId = moduleId;
  let project = { status: 'current', projectId: 'p', incarnation: 'i', writable: true,
    structure: { revision: 's1', value: projectStructure }, instances: new Map([['module', { revision, value: remote }]]) };
  let local = new Map(intent ? [[intent.instanceId, intent]] : []);
  let localStructure = null;
  const commitRequests = [], receiptRequests = [], publications = [], events = [], reads = [];
  const receipts = new Map();
  let waitBeforeCommit, waitAfterCommit, failNext, unknownReceipt = false;
  let capture, beforeDiscard, loadModel;
  const records = new Map();
  const store = {
    get value() { return project.instances.get('module')?.value; },
    get structure() { return project.structure; },
    changeRemote(value, revision, id = 'module') {
      project.instances.set(id, { revision, value: structuredClone(value) });
    },
    changeStructure(value, revision) { project.structure = { revision, value }; },
    removeInstance() {
      project.instances.delete('module');
      const value = { ...structure(), phases: {} };
      project.structure = { revision: 's2', value };
    },
    removeProject() { project = { status: 'missing' }; },
    replaceProject() { project.incarnation = 'new'; },
    activate(id, incarnation = 'i') { activeProject = id; epoch++; activeIncarnation = incarnation; },
    setLocal(value) { local.set(value.instanceId, value); },
    setLocalStructure(value) { localStructure = value; },
    failNext(status) { failNext = status; },
    holdBeforeCommit(pause) { waitBeforeCommit = pause; },
    holdAfterCommit(pause) { waitAfterCommit = pause; },
    setUnknownReceipt(value) { unknownReceipt = value; },
    captureInput(fn) { capture = fn; },
    beforeDiscard(fn) { beforeDiscard = fn; },
    beforeModelLoad(fn) { loadModel = fn; },
    get local() { return local.get('module'); },
    get confirmed() { return confirmed; },
    commitRequests, receipts, receiptRequests, publications, events, reads,
  };
  const stateManager = {
    getActiveProjectId: () => activeProject, getProjectEpoch: () => epoch, getProjectIncarnation: () => activeIncarnation,
    getProjectMergeBase: () => confirmed,
    getMergeDraftInstanceIds: () => local.keys(),
    getInteractiveIntent: (id, instanceId) => id === activeProject ? local.get(instanceId) ?? null : null,
    getStructureIntent: id => id === activeProject ? localStructure : null,
    getAgentDraft: instanceId => instanceId === undefined ? localStructure : local.get(instanceId),
    captureAgentDraft: fn => fn(),
    flushPendingWork: () => { const fn = capture; capture = undefined; fn?.(); },
    async readRevisionedProject(id, { instanceIds } = {}) {
      reads.push({ id, instanceIds });
      const copy = structuredClone(project);
      if (instanceIds && copy.status === 'current') {
        copy.instances = new Map([...copy.instances].filter(([key]) => instanceIds.includes(key)));
      }
      return copy;
    },
    publishMergeSnapshot(base, latest, instanceIds, acknowledgements = []) {
      if (confirmed !== base) return false;
      for (const { intent, state, rebase } of acknowledgements) {
        const current = local.get(intent.instanceId);
        if (current === intent) local.delete(intent.instanceId);
        else if (rebase && current?.base.revision === intent.base.revision) {
          const rebased = rebase(intent.local, current.local, state.value);
          local.set(intent.instanceId, { ...current, base: state, contested: true,
            local: rebased.value, reviewPaths: rebased.overlaps });
        }
      }
      if (latest.status === 'current' && latest.incarnation === activeIncarnation && instanceIds && confirmed) {
        const instances = new Map(confirmed.instances);
        for (const id of instanceIds) {
          if (latest.instances.has(id)) instances.set(id, latest.instances.get(id));
          else instances.delete(id);
        }
        confirmed = { ...latest, instances };
      } else if (latest.status === 'current') confirmed = latest;
      return true;
    },
    getConfirmedInstance: id => confirmed?.instances?.get(id) ?? null,
    publishRevisionedStructure({ structure, intent }) {
      if (intent === localStructure) localStructure = null;
      confirmed = { ...confirmed, structure };
      return true;
    },
    discardMergeIntents(snapshot, intents) {
      const advance = beforeDiscard;
      beforeDiscard = undefined;
      advance?.();
      for (const value of intents) {
        if (value === localStructure) localStructure = null;
        if (local.get(value.instanceId) === value) local.delete(value.instanceId);
      }
      if (snapshot.status === 'current') confirmed = snapshot;
      return true;
    },
    async commitProject(request, guard) {
      commitRequests.push(request);
      const pause = waitBeforeCommit;
      waitBeforeCommit = undefined;
      if (pause) await pause.wait();
      const refused = guard?.();
      if (refused) return { status: refused };
      if (failNext && failNext !== 'lost') {
        const status = failNext;
        failNext = undefined;
        return { status };
      }
      if (project.status === 'missing' || project.incarnation !== request.incarnation) return { status: 'missing' };
      if (request.structure && request.structure.expectedRevision !== project.structure.revision
          || request.instances.some(change => project.instances.get(change.instanceId)?.revision !== change.expectedRevision)
          || [...(request.expectedInstances ?? [])].some(([id, revision]) => project.instances.get(id)?.revision !== revision)) {
        return { status: 'conflict' };
      }
      const instanceRevisions = new Map(), instanceViews = new Map();
      for (const { instanceId, value, view } of request.instances) {
        const current = project.instances.get(instanceId);
        const revision = 'committed-' + (commitRequests.length + 1);
        const kept = Object.fromEntries(view.keys.filter(key => Object.hasOwn(current.value, key))
          .map(key => [key, current.value[key]]));
        instanceViews.set(instanceId, kept);
        instanceRevisions.set(instanceId, revision);
        store.changeRemote({ ...value, ...kept }, revision, instanceId);
      }
      if (request.structure) store.changeStructure(request.structure.value, 'next-structure');
      const receipt = { status: 'committed', operationId: request.operationId,
        structureRevision: project.structure.revision, instanceRevisions, instanceViews };
      receipts.set(request.operationId, receipt);
      const after = waitAfterCommit;
      waitAfterCommit = undefined;
      if (after) await after.wait();
      if (failNext === 'lost') {
        failNext = undefined;
        return { status: 'unconfirmed' };
      }
      return receipt;
    },
    async readCommitOutcome(projectId, incarnation, id) {
      receiptRequests.push({ projectId, incarnation, id });
      return unknownReceipt ? undefined : receipts.get(id) ?? null;
    },
  };
  const instances = {
    ensureModel: async id => {
      if (!records.has(id)) records.set(id, { projectId: activeProject, incarnation: activeIncarnation, epoch });
      return records.get(id);
    },
    getRunModelRecord: id => records.get(id) ?? null,
    hasRunModel: (id, record) => records.get(id) === record,
    publishCommitted(change) {
      const current = confirmed.instances.get(change.instanceId);
      if (change.epoch !== epoch || change.incarnation !== activeIncarnation
          || records.get(change.instanceId) !== change.record
          || current.revision !== change.beforeRevision && current.revision !== change.revision) return false;
      publications.push(change);
      confirmed.instances.set(change.instanceId, { revision: change.revision, value: change.after });
      if (local.get(change.instanceId) === change.intent) local.delete(change.instanceId);
      return true;
    },
  };
  const merge = createProjectMerge({
    stateManager, instances, moduleRegistry: { loadModule: async () => {
      await loadModel?.();
      return { Model: FixtureModel, historyOptions: { mode: 'snapshot' } };
    } },
    eventBus: { emit: (name, data) => events.push({ name, data }) },
  });
  return { merge, store };
}

function chooseTitle(merge, choice = 'local') {
  const view = merge.getConflict('p');
  const unitId = view.entries.get('module').result.conflicts.find(unit => unit.paths[0][0] === 'title').id;
  merge.choose('p', 'module', unitId, choice);
}

suite('project merge coordinator', () => {
  test('merges independent Charter header edits from a real 1.0 persisted base', async () => {
    const charter = new CharterModel().toJSON();
    const base = { _schema: { ...charter._schema, version: '1.0' }, problemStatement: 'Existing charter', goals: [] };
    const local = CharterModel.fromJSON(base).toJSON();
    local.header.area = 'Quality';
    const remote = CharterModel.fromJSON(base).toJSON();
    remote.header.process = 'Inspection';
    const intent = { ...draft(local), base: { revision: 'r1', value: base } };
    const { merge, store } = fixture(intent, remote, 'r2', CharterModel, 'project-charter');

    await merge.resolveInteractive(intent);

    assertEqual(merge.getConflict('p'), null);
    assertDeepEqual(store.value.header, { ...remote.header, area: 'Quality' });
    assertEqual(store.value.problemStatement, 'Existing charter');
    assertEqual(store.commitRequests.length, 1);
  });

  test('adopts an equivalent legacy Store revision without writing a migration-only commit', async () => {
    const charter = new CharterModel().toJSON();
    const base = { _schema: { ...charter._schema, version: '1.0' }, problemStatement: 'Before' };
    const remote = { ...base, problemStatement: 'Changed' };
    const intent = { ...draft(CharterModel.fromJSON(remote).toJSON()), base: { revision: 'r1', value: base } };
    const { merge, store } = fixture(intent, remote, 'r2', CharterModel, 'project-charter');

    await merge.resolveInteractive(intent);

    assertEqual(merge.getConflict('p'), null);
    assertEqual(store.commitRequests.length, 0);
    assertDeepEqual(store.publications[0].after, remote);
  });

  test('uses the migrated cell layout of a legacy worksheet as the conflict base', async () => {
    const base = { sheets: [{ id: 'sheet_1', name: 'Measurements', state: {
      rowCount: 1, columns: [{ id: 'width', name: 'Width', type: 'numeric', values: [1] }],
    } }], activeSheetId: 'sheet_1', sheetCounter: 1 };
    const local = WorksheetModel.fromJSON(base).toJSON();
    const remote = WorksheetModel.fromJSON(base).toJSON();
    local.sheets[0].data.columns[0][0] = 2;
    remote.sheets[0].data.columns[0][0] = 3;
    const intent = { ...draft(local), base: { revision: 'r1', value: base } };
    const { merge } = fixture(intent, remote, 'r2', WorksheetModel, 'worksheet');

    await merge.resolveInteractive(intent);

    const unit = merge.getConflict('p').entries.get('module').result.conflicts[0];
    assertDeepEqual(unit.paths, [['sheets', 'sheet_1']]);
    assertDeepEqual(unit.base.data.columns, [[1]]);
  });

  test('requires a new Charter edit that fails validation to be resolved explicitly', async () => {
    const current = new CharterModel().toJSON();
    const base = { _schema: { ...current._schema, version: '1.0' }, problemStatement: 'Before' };
    const local = CharterModel.fromJSON(base).toJSON();
    local.header.area = 123;
    const remote = CharterModel.fromJSON({ ...base, problemStatement: 'Changed' }).toJSON();
    const intent = { ...draft(local), base: { revision: 'r1', value: base } };
    const { merge, store } = fixture(intent, remote, 'r2', CharterModel, 'project-charter');

    await merge.resolveInteractive(intent);

    const conflict = merge.getConflict('p');
    assertEqual(conflict.canConfirm, false);
    const unit = conflict.entries.get('module').result.conflicts.find(unit => unit.error);
    assertEqual(unit.local.header.area, 123);
    merge.choose('p', 'module', unit.id, 'local');
    assertEqual(merge.getConflict('p').canConfirm, false);
    assertEqual(store.commitRequests.length, 0);
  });

  test('rereads before confirming and clears a choice when its stored value changes', async () => {
    const intent = draft();
    const { merge, store } = fixture(intent);
    await merge.resolveInteractive(intent);
    chooseTitle(merge);
    store.changeRemote(saved('Neuer'), 'r3');
    await merge.confirm('p');
    assertEqual(store.value.title, 'Neuer');
    assertEqual(merge.getConflict('p').canConfirm, false);
    assertEqual(store.commitRequests.length, 0);
  });

  test('serializes a project and refreshes after a different revision wins during commit', async () => {
    const intent = draft();
    const { merge, store } = fixture(intent);
    await Promise.all([merge.resolveInteractive(intent), merge.resolveInteractive(intent)]);
    chooseTitle(merge);
    const hold = barrier();
    store.holdBeforeCommit(hold);
    const confirm = merge.confirm('p');
    await hold.entered;
    const duplicate = merge.confirm('p');
    store.changeRemote(saved('Neuer'), 'r3');
    const notice = merge.onStoreChange({ projectId: 'p', instanceIds: ['module'], structureChanged: false });
    hold.release();
    await Promise.all([confirm, duplicate, notice]);
    assertEqual(store.commitRequests.length, 1);
    assertEqual(store.publications.length, 0);
    assertEqual(merge.getConflict('p').canConfirm, false);
    assertEqual(merge.getConflict('p').entries.get('module').remoteRevision, 'r3');
  });

  test('publishes the remote Store stand without a local draft', async () => {
    const { merge, store } = fixture(null);
    await merge.onStoreChange({ projectId: 'p', structureChanged: false });
    assertEqual(store.confirmed.instances.get('module').value.title, 'Fremd');
    assertEqual(merge.hasConflict('p'), false);
    assertEqual(store.commitRequests.length, 0);
    assertEqual(store.reads[0].instanceIds, undefined);
  });

  test('keeps an unchanged choice and retains the view saved during the transaction', async () => {
    const intent = draft();
    const { merge, store } = fixture(intent);
    await merge.resolveInteractive(intent);
    chooseTitle(merge);
    store.changeRemote(saved('Fremd', 'owner'), 'r3');
    const hold = barrier();
    store.holdBeforeCommit(hold);
    const confirm = merge.confirm('p');
    await hold.entered;
    store.changeRemote(saved('Fremd', 'owner', 'latest-view'), 'r3');
    hold.release();
    await confirm;
    assertEqual(merge.hasConflict('p'), false);
    assertEqual(store.value.title, 'Lokal');
    assertEqual(store.value.owner, 'owner');
    assertEqual(store.value.selection, 'latest-view');
    assertDeepEqual(store.commitRequests[0].instances[0].view, { keys: ['selection'], changed: {}, removed: [] });
    assertEqual(store.publications[0].beforeRevision, 'r3');
    assertEqual(store.publications[0].before.title, 'Fremd');
    assertEqual(store.publications[0].after.selection, 'latest-view');
    assertEqual(store.publications[0].history.kind, 'snapshot');
    assertEqual(store.publications[0].intent === intent, true);
  });

  test('a known receipt acknowledges its exact draft after another writer reverts the commit', async () => {
    const intent = draft();
    const { merge, store } = fixture(intent, saved('Basis'));
    const hold = barrier();
    store.holdAfterCommit(hold);
    const merging = merge.resolveInteractive(intent);
    await hold.entered;
    assertEqual(store.value.title, 'Lokal');
    store.changeRemote(saved('Basis'), 'reverted-after-merge');
    hold.release();
    await merging;
    assertEqual(store.value.title, 'Basis');
    assertEqual(store.commitRequests.length, 1);
    assertEqual(store.local, undefined);
    assertEqual(store.publications.length, 0);
    assertEqual(merge.hasConflict('p'), false);
  });

  test('validates a later draft delta without restoring a field previously resolved to the Store side', async () => {
    const RangeModel = defineModel({
      fields: { lower: number(), upper: number({ default: 10 }), note: text() },
      invariants: { range: { fields: ['upper', 'lower'], test: model => model.lower <= model.upper } },
    });
    const base = new RangeModel().toJSON();
    const local = { ...base, upper: 12, note: 'local note' };
    const remote = { ...base, upper: 8 };
    const intent = { ...draft(local), base: { revision: 'r1', value: base } };
    const { merge, store } = fixture(intent, remote, 'r2', RangeModel);
    await merge.resolveInteractive(intent);
    const unit = merge.getConflict('p').entries.get('module').result.conflicts[0];
    merge.choose('p', 'module', unit.id, 'remote');
    const hold = barrier();
    store.holdAfterCommit(hold);
    const confirmation = merge.confirm('p');
    try {
      await hold.entered;
      store.setLocal({ ...intent, local: { ...local, lower: 11 } });
    } finally { hold.release(); }
    await confirmation;
    assertEqual(store.commitRequests.length, 1);
    assertDeepEqual([store.local.local.lower, store.local.local.upper], [11, 8]);
    const conflict = merge.getConflict('p');
    assertEqual(conflict.canConfirm, false);
    assertEqual(conflict.entries.get('module').result.conflicts[0].invariant, 'range');
  });

  test('requires a new choice when a later worksheet edit overlaps the previously rejected sheet', async () => {
    const initial = new WorksheetModel();
    const sheetId = initial.activeSheetId;
    const columnId = initial.sheets[0].columns[0].id;
    const otherSheetId = initial.addSheet({ name: 'Other sheet' });
    const base = initial.toJSON();
    const local = WorksheetModel.fromJSON(base);
    const remote = WorksheetModel.fromJSON(base);
    local.setCells({ sheetId, columnId, startRow: 0, values: ['rejected cell'] });
    local.renameSheet({ id: otherSheetId, name: 'independent local change' });
    remote.setCells({ sheetId, columnId, startRow: 0, values: ['stored cell'] });
    const intent = { ...draft(local.toJSON()), base: { revision: 'r1', value: base } };
    const { merge, store } = fixture(intent, remote.toJSON(), 'r2', WorksheetModel, 'worksheet');
    await merge.resolveInteractive(intent);
    const unit = () => merge.getConflict('p').entries.get('module').result.conflicts[0];
    merge.choose('p', 'module', unit().id, 'remote');
    const hold = barrier();
    store.holdAfterCommit(hold);
    const confirmation = merge.confirm('p');
    try {
      await hold.entered;
      local.setCells({ sheetId, columnId, startRow: 1, values: ['later input'] });
      store.setLocal({ ...intent, local: local.toJSON() });
    } finally { hold.release(); }
    await confirmation;
    assertEqual(store.commitRequests.length, 1);
    assertEqual(merge.getConflict('p').canConfirm, false);
    assertDeepEqual(unit().paths, [['sheets', sheetId]]);
    assertEqual(unit().choice, undefined);
    assertDeepEqual(unit().local.data.columns[0].slice(0, 2), ['rejected cell', 'later input']);
    assertDeepEqual(unit().remote.data.columns[0].slice(0, 2), ['stored cell', null]);
    merge.choose('p', 'module', unit().id, 'remote');
    await merge.confirm('p');
    assertEqual(merge.hasConflict('p'), false);
    assertEqual(store.commitRequests.length, 1);
    assertDeepEqual(store.value.sheets[0].data.columns[0].slice(0, 2), ['stored cell', null]);
    assertEqual(store.value.sheets[1].name, 'independent local change');
  });

  test('installs the current choice if another entry suspends the same refresh', async () => {
    const intent = draft();
    const { merge, store } = fixture(intent);
    const second = { ...draft(saved('Local second')), instanceId: 'other' };
    store.setLocal(second);
    store.changeRemote(saved('Remote second'), 'r2', 'other');
    const value = structure();
    value.phases.define.push({ instanceId: 'other', moduleId: 'fixture' });
    store.changeStructure(value, 's2');
    const notice = { projectId: 'p', structureChanged: true };
    await merge.onStoreChange(notice);
    chooseTitle(merge, 'remote');
    const unit = merge.getConflict('p').entries.get('other').result.conflicts[0];
    merge.choose('p', 'other', unit.id, 'local');
    const hold = barrier();
    let loads = 0;
    store.beforeModelLoad(() => { if (++loads === 2) return hold.wait(); });
    const refresh = merge.onStoreChange(notice);
    await hold.entered;
    chooseTitle(merge, 'local');
    const confirm = merge.confirm('p');
    hold.release();
    await Promise.all([refresh, confirm]);
    assertEqual(store.value.title, 'Lokal');
    assertEqual(store.commitRequests.length, 1);
    assertEqual(store.commitRequests[0].instances.some(change => change.instanceId === 'module'), true);
  });

  test('publishes the newer view at the confirmed merged content revision', async () => {
    const intent = draft();
    const { merge, store } = fixture(intent);
    await merge.resolveInteractive(intent);
    chooseTitle(merge);
    const hold = barrier();
    store.holdAfterCommit(hold);
    const confirm = merge.confirm('p');
    await hold.entered;
    const receipt = [...store.receipts.values()][0];
    store.changeRemote({ ...store.value, selection: 'newer view' }, receipt.instanceRevisions.get('module'));
    hold.release();
    await confirm;
    assertEqual(store.publications[0].after.selection, 'newer view');
    assertEqual(store.publications[0].history.kind, 'snapshot');
    assertEqual(merge.hasConflict('p'), false);
  });

  test('automatically commits independent local and stored fields', async () => {
    const intent = draft();
    const { merge, store } = fixture(intent, saved('Basis', 'remote owner'));
    await merge.onStoreChange({ projectId: 'p', instanceIds: ['module'], structureChanged: false });
    assertEqual(merge.hasConflict('p'), false);
    assertDeepEqual([store.value.title, store.value.owner], ['Lokal', 'remote owner']);
    assertEqual(store.publications[0].history.kind, 'snapshot');
    assertEqual(store.events.some(event => event.name === 'project:conflict'), false);
  });

  test('replays earlier choices to preserve an unchanged overlapping invariant group', async () => {
    const InvariantModel = defineModel({
      fields: { a: number(), b: number({ default: 10 }), c: number({ default: 20 }), note: text() },
      invariants: {
        first: { fields: ['a', 'b'], test: model => model.a <= model.b },
        second: { fields: ['b', 'c'], test: model => model.b <= model.c },
      },
    });
    const base = new InvariantModel().toJSON();
    const local = { ...base, a: 8, b: 8, c: 8 };
    const remote = { ...base, b: 4, c: 5 };
    const intent = { ...draft(local), base: { revision: 'r1', value: base } };
    const { merge, store } = fixture(intent, remote, 'r2', InvariantModel);
    await merge.resolveInteractive(intent);
    const group = () => merge.getConflict('p').entries.get('module').result.conflicts.find(unit => unit.invariant);
    merge.choose('p', 'module', group().id, 'local');
    assertDeepEqual(group().paths, [['a'], ['b'], ['c']]);
    merge.choose('p', 'module', group().id, 'local');
    store.changeRemote({ ...remote, note: 'new revision' }, 'r3');
    await merge.onStoreChange({ projectId: 'p', instanceIds: ['module'], structureChanged: false });
    assertEqual(merge.getConflict('p').canConfirm, true);
    assertEqual(group().choice, 'local');
    store.changeRemote({ ...remote, c: 6, note: 'new revision' }, 'r4');
    await merge.confirm('p');
    assertEqual(merge.getConflict('p').canConfirm, false);
    assertEqual(group().choice, undefined);
    assertEqual(store.commitRequests.length, 0);
  });

  test('acknowledges identical values without writing or creating history', async () => {
    const intent = draft();
    const { merge, store } = fixture(intent, saved('Lokal'));
    await merge.resolveInteractive(intent);
    assertEqual(store.commitRequests.length, 0);
    assertEqual(store.publications[0].history.kind, 'remote');
    assertEqual(store.publications[0].revision, 'r2');
    assertEqual(merge.hasConflict('p'), false);
  });

  test('keeps the draft and no history on rejection, then recovers the same receipt', async () => {
    const intent = draft();
    const { merge, store } = fixture(intent);
    await merge.resolveInteractive(intent);
    chooseTitle(merge);
    store.failNext('read_only');
    await merge.confirm('p');
    assertEqual(store.local === intent, true);
    assertEqual(Boolean(merge.getConflict('p').error), true);
    assertEqual(store.publications.length, 0);
    store.failNext('lost');
    store.setUnknownReceipt(true);
    await merge.confirm('p');
    const operationId = store.commitRequests[1].operationId;
    assertEqual(store.receiptRequests[0].id, operationId);
    assertEqual(store.publications.length, 0);
    store.setUnknownReceipt(false);
    await merge.confirm('p');
    assertEqual(store.receiptRequests[1].id, operationId);
    assertEqual(store.commitRequests.length, 2);
    assertEqual(store.publications.length, 1);
    assertEqual(merge.hasConflict('p'), false);
  });

  test('sync-flushes open input and compares its newest generation before commit', async () => {
    const intent = draft();
    const { merge, store } = fixture(intent);
    await merge.resolveInteractive(intent);
    chooseTitle(merge);
    const hold = barrier();
    store.holdBeforeCommit(hold);
    const confirm = merge.confirm('p');
    await hold.entered;
    store.captureInput(() => store.setLocal({ ...intent, local: saved('Neu eingegeben') }));
    hold.release();
    await confirm;
    assertEqual(store.value.title, 'Fremd');
    assertEqual(store.local.local.title, 'Neu eingegeben');
    assertEqual(merge.getConflict('p').canConfirm, false);
    assertEqual(store.publications.length, 0);
  });

  test('fences inactive and replaced activations without leaking a dialog to another project', async () => {
    const intent = draft();
    const { merge, store } = fixture(intent);
    await merge.resolveInteractive(intent);
    chooseTitle(merge);
    const hold = barrier();
    store.holdBeforeCommit(hold);
    const confirm = merge.confirm('p');
    await hold.entered;
    store.activate('other');
    hold.release();
    await confirm;
    assertEqual(merge.hasConflict('other'), false);
    assertEqual(store.value.title, 'Fremd');
    assertEqual(store.publications.length, 0);
    store.activate('p');
    store.replaceProject();
    await merge.onStoreChange({ projectId: 'p', structureChanged: true });
    assertEqual(merge.getConflict('p').deleted, true);
    assertEqual(merge.getConflict('p').entries.get('module').intent.local.title, 'Lokal');
  });

  test('retains a deleted instance draft until it is explicitly discarded', async () => {
    const intent = draft();
    const { merge, store } = fixture(intent);
    await merge.resolveInteractive(intent);
    chooseTitle(merge);
    store.removeInstance();
    await merge.confirm('p');
    assertEqual(merge.getConflict('p').entries.get('module').deleted, true);
    assertEqual(store.local === intent, true);
    assertEqual(store.commitRequests.length, 0);
    await merge.discard('p');
    assertEqual(store.local, undefined);
    assertEqual(merge.hasConflict('p'), false);
    assertEqual(store.value, undefined);
  });

  test('keeps a newer local generation visible when discarding a deleted project', async () => {
    const intent = draft();
    const { merge, store } = fixture(intent);
    store.removeProject();
    await merge.onStoreChange({ projectId: 'p', structureChanged: true });
    assertEqual(merge.getConflict('p').deleted, true);
    store.beforeDiscard(() => store.setLocal({ ...intent, local: saved('Newer local draft') }));
    await merge.discard('p');
    assertEqual(merge.getConflict('p').deleted, true);
    assertEqual(merge.getConflict('p').entries.get('module').intent.local.title, 'Newer local draft');
    await merge.discard('p');
    assertEqual(merge.hasConflict('p'), false);
  });

  test('compares and commits project structure as one unit', async () => {
    const { merge, store } = fixture(null);
    const intent = { projectId: 'p', incarnation: 'i',
      base: { revision: 's1', value: structure() }, local: structure('Lokal') };
    store.setLocalStructure(intent);
    store.changeStructure(structure('Fremd'), 's2');
    await merge.resolveStructure(intent);
    const unit = merge.getConflict('p').entries.get('structure').result.conflicts[0];
    merge.choose('p', 'structure', unit.id, 'local');
    await merge.confirm('p');
    assertDeepEqual(store.commitRequests[0].instances, []);
    assertEqual(store.commitRequests[0].structure.expectedRevision, 's2');
    assertEqual(store.structure.value.projectMeta.name, 'Lokal');
    assertEqual(merge.hasConflict('p'), false);
  });

  test('confirms all entries in the dialog in one conditional Store write', async () => {
    const intent = draft();
    const { merge, store } = fixture(intent);
    const second = { ...draft(saved('Lokal 2')), instanceId: 'other' };
    store.setLocal(second);
    store.changeRemote(saved('Fremd 2'), 'r2', 'other');
    const value = structure();
    value.phases.define.push({ instanceId: 'other', moduleId: 'fixture' });
    store.changeStructure(value, 's2');
    await merge.onStoreChange({ projectId: 'p', structureChanged: true });
    chooseTitle(merge);
    const unit = merge.getConflict('p').entries.get('other').result.conflicts[0];
    merge.choose('p', 'other', unit.id, 'local');
    await merge.confirm('p');
    assertEqual(store.commitRequests.length, 1);
    assertDeepEqual(store.commitRequests[0].instances.map(change => change.instanceId).sort(), ['module', 'other']);
    assertEqual(store.publications.length, 2);
    assertEqual(merge.hasConflict('p'), false);
  });
});
