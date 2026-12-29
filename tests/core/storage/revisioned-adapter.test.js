import { suite, test, assertEqual, assertDeepEqual } from '../../test-utils.js';
import { LocalAdapter } from '../../../js/core/storage/local-adapter.js';
import * as contract from '../../../js/core/storage/storage-adapter.js';
import { openDB } from '../../../js/core/idb-store.js';
import { uid } from '../../../js/core/uid.js';

function fixtureData() {
  const instanceIds = [uid(), uid()];
  const structure = {
    projectMeta: { name: 'Revisioned fixture', cycle: 'dmaic' },
    phases: { define: instanceIds.map(instanceId => ({ instanceId, moduleId: 'sipoc' })) },
    phaseAchievement: {}, phaseAchievementHistory: {}, chartEdits: {}, dashboard: null,
  };
  return { instanceIds, structure };
}

async function localFixture() {
  const { instanceIds, structure } = fixtureData();
  const prefix = 'revisioned-test_' + uid() + '_';
  let abort = false;
  const a = new LocalAdapter(prefix, {
    async openDB() {
      const db = await openDB();
      if (!abort) return db;
      return {
        transaction(...args) {
          const tx = db.transaction(...args);
          if (args[1] === 'readwrite') {
            abort = false;
            tx.addEventListener('success', event => {
              if (event.target.source?.name === 'revisionedReceipts') tx.abort();
            }, { capture: true });
          }
          return tx;
        },
      };
    },
  });
  const b = new LocalAdapter(prefix);
  const projectId = a.createProject(structure.projectMeta.name);
  a.saveProjectMeta(projectId, structure);
  a.putModule(projectId, instanceIds[0], { n: 0, selection: 'initial' });
  await a.flush();
  return { a, b, projectId, instanceIds, abortNext: () => { abort = true; } };
}

function barrier() {
  let release;
  const waiting = new Promise(resolve => { release = resolve; });
  return { waiting, release };
}

function externalFixture() {
  const { instanceIds, structure } = fixtureData();
  const projectId = uid();
  const project = {
    status: 'current', projectId, incarnation: uid(), writable: true,
    structure: { revision: uid(), value: structure },
    instances: new Map(instanceIds.map((id, i) => [
      id, { revision: uid(), value: i === 0 ? { n: 0, selection: 'initial' } : null },
    ])),
  };
  const receipts = new Map();
  let abort = false;
  let queued = Promise.resolve();
  function commit(request) {
    if (receipts.has(request.operationId)) return receipts.get(request.operationId);
    if (abort) { abort = false; return { status: 'conflict' }; }
    const next = structuredClone(project);
    if (request.structure) {
      if (request.structure.expectedRevision !== project.structure.revision) return { status: 'conflict' };
      next.structure = { revision: uid(), value: request.structure.value };
    }
    const members = new Set(next.structure.value.phases.define.map(item => item.instanceId));
    for (const id of next.instances.keys()) if (!members.has(id)) next.instances.delete(id);
    for (const id of members) if (!next.instances.has(id)) next.instances.set(id, { revision: uid(), value: null });
    const instanceRevisions = new Map();
    const instanceViews = new Map();
    for (const change of request.instances) {
      const id = change.instanceId;
      const previous = project.instances.get(id);
      if (!members.has(id) || (previous?.revision ?? null) !== change.expectedRevision) return { status: 'conflict' };
      const value = structuredClone(change.value);
      const old = structuredClone(previous?.value ?? null);
      const view = {};
      for (const key of change.view?.keys ?? []) {
        if (old && Object.hasOwn(old, key)) {
          view[key] = old[key];
          delete old[key];
        }
        if (value) delete value[key];
      }
      const revision = previous && JSON.stringify(old) === JSON.stringify(value) ? previous.revision : uid();
      if (value && change.view) {
        Object.assign(view, change.view.changed);
        for (const key of change.view.removed) delete view[key];
        Object.assign(value, view);
      }
      next.instances.set(id, { revision, value });
      instanceRevisions.set(id, revision);
      instanceViews.set(id, value ? view : {});
    }
    Object.assign(project, next);
    const result = {
      status: 'committed', operationId: request.operationId,
      structureRevision: project.structure.revision, instanceRevisions, instanceViews,
    };
    receipts.set(request.operationId, result);
    return result;
  }

  class ExternalAdapter extends contract.StorageAdapter {
    supportsRevisionedWrites = true;

    async readRevisionedProject(id, { instanceIds: filter } = {}) {
      await queued;
      if (id !== projectId) return { status: 'missing' };
      const snapshot = structuredClone(project);
      if (filter) for (const member of snapshot.instances.keys()) {
        if (!filter.includes(member)) snapshot.instances.delete(member);
      }
      return snapshot;
    }

    async commitProject(request) {
      const reply = barrier();
      const transaction = queued.then(() => {
        if (request.projectId !== projectId) return { status: 'missing' };
        if (request.incarnation !== project.incarnation) return { status: 'conflict' };
        return commit(structuredClone(request));
      });
      queued = transaction.then(reply.release);
      return structuredClone(await reply.waiting);
    }

    async readCommitOutcome(id, incarnation, operationId) {
      await queued;
      return id === projectId && incarnation === project.incarnation
        ? structuredClone(receipts.get(operationId) ?? null) : null;
    }
  }

  return { a: new ExternalAdapter(), b: new ExternalAdapter(), projectId, instanceIds, abortNext: () => { abort = true; } };
}

function request(base, instances, structure) {
  return { projectId: base.projectId, incarnation: base.incarnation, operationId: uid(), instances, structure };
}

function change(base, instanceId, value) {
  return { instanceId, expectedRevision: base.instances.get(instanceId)?.revision ?? null, value };
}

for (const [name, fixture] of [['local IDB', localFixture], ['simulated external port', externalFixture]]) {
  suite('Revisioned adapter contract — ' + name, () => {
    test('commits exactly one simultaneous write against the same revision', async () => {
      const { a, b, projectId, instanceIds: [id] } = await fixture();
      const base = await a.readRevisionedProject(projectId, { instanceIds: [id] });
      assertEqual(a.supportsRevisionedWrites, true);
      assertEqual(base.instances.size, 1);
      assertEqual(base.structure.value.phases.define.length, 2);
      const left = request(base, [change(base, id, { n: 1 })]);
      const right = request(base, [change(base, id, { n: 2 })]);
      const results = await Promise.all([a.commitProject(left), b.commitProject(right)]);
      assertEqual(results.map(result => result.status).sort().join(','), 'committed,conflict');
      const winner = results.findIndex(result => result.status === 'committed');
      const won = results[winner];
      const retry = await a.commitProject([left, right][winner]);
      assertEqual(retry.instanceRevisions.get(id), won.instanceRevisions.get(id));
      assertEqual((await b.readRevisionedProject(projectId)).instances.get(id).value.n, winner + 1);
    });

    test('commits independent targets from the same snapshot', async () => {
      const { a, b, projectId, instanceIds: [left, right] } = await fixture();
      const base = await a.readRevisionedProject(projectId);
      assertEqual(base.instances.get(right).value, null);
      const results = await Promise.all([
        a.commitProject(request(base, [change(base, left, { n: 2 })])),
        b.commitProject(request(base, [change(base, right, { n: 3 })])),
      ]);
      assertEqual(results.map(result => result.status).join(','), 'committed,committed');
      const current = await b.readRevisionedProject(projectId);
      assertEqual(current.instances.get(left).value.n, 2);
      assertEqual(current.instances.get(right).value.n, 3);
    });

    test('recovers a lost reply after a later commit on the same target', async () => {
      const { a, b, projectId, instanceIds: [id] } = await fixture();
      const base = await a.readRevisionedProject(projectId);
      const first = request(base, [change(base, id, { n: 1 })]);
      const applied = barrier();
      const transport = async () => {
        await a.commitProject(first);
        applied.release();
        return { status: 'unconfirmed' };
      };
      assertEqual((await transport()).status, 'unconfirmed');
      await applied.waiting;
      const afterFirst = await b.readRevisionedProject(projectId);
      await b.commitProject(request(afterFirst, [change(afterFirst, id, { n: 2 })]));
      const receipt = await b.readCommitOutcome(projectId, base.incarnation, first.operationId);
      assertEqual(receipt.operationId, first.operationId);
      assertEqual(receipt.instanceRevisions.get(id), afterFirst.instances.get(id).revision);
      assertEqual((await a.commitProject(first)).instanceRevisions.get(id), receipt.instanceRevisions.get(id));
      assertDeepEqual((await b.readRevisionedProject(projectId)).instances.get(id).value, { n: 2 });
    });

    test('rejects every target and the structure when one target is stale', async () => {
      const { a, b, projectId, instanceIds: [left, right] } = await fixture();
      const base = await a.readRevisionedProject(projectId);
      await b.commitProject(request(base, [change(base, right, { n: 2 })]));
      const structure = { expectedRevision: base.structure.revision, value: { ...base.structure.value, dashboard: {} } };
      const failed = request(base, [change(base, left, { n: 3 }), change(base, right, { n: 4 })], structure);
      assertEqual((await a.commitProject(failed)).status, 'conflict');
      const current = await b.readRevisionedProject(projectId);
      assertDeepEqual(current.structure, base.structure);
      assertDeepEqual(current.instances.get(left), base.instances.get(left));
      assertDeepEqual(current.instances.get(right).value, { n: 2 });
      assertEqual(await b.readCommitOutcome(projectId, base.incarnation, failed.operationId), null);
    });

    test('rolls back data and receipt when the transaction aborts', async () => {
      const { a, b, projectId, instanceIds: [id], abortNext } = await fixture();
      const base = await a.readRevisionedProject(projectId);
      const failed = request(base, [change(base, id, { n: 3 })]);
      abortNext();
      assertEqual((await a.commitProject(failed)).status, 'conflict');
      assertDeepEqual((await b.readRevisionedProject(projectId)).instances.get(id), base.instances.get(id));
      assertEqual(await b.readCommitOutcome(projectId, base.incarnation, failed.operationId), null);
    });

    test('admits new members and rejects late saves to removed members', async () => {
      const { a, b, projectId, instanceIds: [removed] } = await fixture();
      const base = await a.readRevisionedProject(projectId);
      const added = uid();
      const phases = { define: [...base.structure.value.phases.define.slice(1), { instanceId: added, moduleId: 'sipoc' }] };
      const structure = { expectedRevision: base.structure.revision, value: { ...base.structure.value, phases } };
      assertEqual((await b.commitProject(request(base, [change(base, added, { n: 5 })], structure))).status, 'committed');
      assertEqual((await a.commitProject(request(base, [change(base, removed, { n: 6 })]))).status, 'conflict');
      const current = await a.readRevisionedProject(projectId);
      assertEqual(current.instances.has(removed), false);
      assertDeepEqual(current.instances.get(added).value, { n: 5 });
    });

    test('confirms the concurrent saved view while retaining a content revision for view-only writes', async () => {
      const { a, b, projectId, instanceIds: [id] } = await fixture();
      const base = await a.readRevisionedProject(projectId);
      const withView = (n, selection) => ({
        ...change(base, id, { n, selection }),
        view: { keys: ['selection'], changed: {}, removed: [] },
      });
      const view = withView(0, 'foreign');
      view.view.changed.selection = 'foreign';
      const moved = await b.commitProject(request(base, [view]));
      assertEqual(moved.instanceRevisions.get(id), base.instances.get(id).revision);
      const edit = withView(1, 'initial');
      const result = await a.commitProject(request(base, [edit]));
      const confirmed = await b.readCommitOutcome(projectId, base.incarnation, result.operationId);
      const expected = { n: 1, selection: 'foreign' };
      assertDeepEqual((await b.readRevisionedProject(projectId)).instances.get(id).value, expected);
      assertDeepEqual(confirmed.instanceViews.get(id), { selection: 'foreign' });
      assertDeepEqual(contract.committedInstanceValue(edit.value, edit.view.keys, result, id), expected);
      assertDeepEqual(contract.committedInstanceValue(edit.value, edit.view.keys, confirmed, id), expected);
    });
  });
}
