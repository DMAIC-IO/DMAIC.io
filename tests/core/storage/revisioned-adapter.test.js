import { suite, test, assertEqual, assertDeepEqual } from '../../test-utils.js';
import { LocalAdapter } from '../../../js/core/storage/local-adapter.js';
import * as contract from '../../../js/core/storage/storage-adapter.js';
import { ANSWER_LIMIT, openDB } from '../../../js/core/idb-store.js';
import { VERSION } from '../../../js/core/version.js';
import { uid } from '../../../js/core/uid.js';

function fixtureData() {
  const instanceIds = [uid(), uid()];
  const structure = {
    projectMeta: { name: 'Revisioned fixture', cycle: 'dmaic' },
    phases: { define: instanceIds.map(instanceId => ({ instanceId, moduleId: 'sipoc' })), measure: null },
    phaseAchievement: {}, phaseAchievementHistory: {}, chartEdits: {}, dashboard: null, version: VERSION,
  };
  return { instanceIds, structure };
}

async function localFixture(writable = true) {
  const { instanceIds, structure } = fixtureData();
  const prefix = 'revisioned-test_' + uid() + '_';
  let abort = false;
  let held;
  let openHeld;
  const a = new LocalAdapter(prefix, {
    async openDB() {
      if (openHeld) {
        const { opened, reply } = openHeld;
        openHeld = undefined;
        opened.release();
        await reply.waiting;
      }
      const db = await openDB();
      if (!abort && !held) return db;
      return {
        transaction(...args) {
          const tx = db.transaction(...args);
          if (args[1] !== 'readwrite') return tx;
          if (abort) {
            abort = false;
            const objectStore = tx.objectStore.bind(tx);
            tx.objectStore = name => {
              const store = objectStore(name);
              if (name === 'revisionedReceipts') {
                const add = store.add.bind(store);
                store.add = (...args) => {
                  const receipt = add(...args);
                  receipt.addEventListener('success', () => tx.abort());
                  return receipt;
                };
              }
              return store;
            };
          }
          if (held) {
            const { persisted, reply } = held;
            held = undefined;
            Object.defineProperty(tx, 'oncomplete', {
              set(callback) {
                tx.addEventListener('complete', event => {
                  persisted.release();
                  reply.waiting.then(() => callback(event));
                });
              },
            });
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
  if (!writable) a.setProjectStatus(projectId, 'completed');
  return {
    a, b, projectId, instanceIds, abortNext: () => { abort = true; },
    holdNextDatabaseOpen() {
      const opened = barrier();
      const reply = barrier();
      openHeld = { opened, reply };
      return { opened: opened.waiting, release: reply.release };
    },
    holdNextReply() {
      const persisted = barrier();
      const reply = barrier();
      held = { persisted, reply };
      return { persisted: persisted.waiting, release: reply.release };
    },
  };
}

function barrier() {
  let release;
  const waiting = new Promise(resolve => { release = resolve; });
  return { waiting, release };
}

function externalFixture(writable = true) {
  const { instanceIds, structure } = fixtureData();
  const projectId = uid();
  const project = {
    status: 'current', projectId, incarnation: uid(), writable,
    structure: { revision: uid(), value: structure },
    instances: new Map(instanceIds.map((id, i) => [
      id, { revision: uid(), value: i === 0 ? { n: 0, selection: 'initial' } : null },
    ])),
  };
  const receipts = new Map();
  let abort = false;
  let queued = Promise.resolve();
  let held;
  function commit(request) {
    if (receipts.has(request.operationId)) return receipts.get(request.operationId);
    if (!project.writable) return { status: 'read_only' };
    for (const [id, revision] of request.expectedInstances ?? []) {
      if (project.instances.get(id)?.revision !== revision) return { status: 'conflict' };
    }
    const targets = new Set(request.instances.map(change => change.instanceId));
    if (targets.size !== request.instances.length) return { status: 'conflict' };
    const next = structuredClone(project);
    if (request.structure) {
      if (request.structure.expectedRevision !== project.structure.revision) return { status: 'conflict' };
      if (JSON.stringify(project.structure.value) !== JSON.stringify(request.structure.value)) {
        next.structure = { revision: uid(), value: request.structure.value };
      }
    }
    const members = new Map();
    for (const phase of Object.values(next.structure.value.phases)) {
      if (phase == null) continue;
      if (!Array.isArray(phase)) return { status: 'conflict' };
      for (const item of phase) {
        if (!item || typeof item !== 'object' || Array.isArray(item) || typeof item.instanceId !== 'string'
          || typeof item.moduleId !== 'string' || members.has(item.instanceId)) {
          return { status: 'conflict' };
        }
        members.set(item.instanceId, item.moduleId);
      }
    }
    for (const phase of Object.values(project.structure.value.phases)) {
      for (const item of phase ?? []) {
        const updated = members.get(item.instanceId);
        if (updated !== undefined && updated !== item.moduleId) return { status: 'conflict' };
      }
    }
    for (const id of next.instances.keys()) if (!members.has(id)) next.instances.delete(id);
    for (const id of members.keys()) if (!next.instances.has(id)) next.instances.set(id, { revision: uid(), value: null });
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
        if (Object.hasOwn(change.view.changed, key)) view[key] = change.view.changed[key];
      }
      const revision = previous && JSON.stringify(old) === JSON.stringify(value) ? previous.revision : uid();
      if (value && change.view) {
        for (const key of change.view.removed) delete view[key];
        Object.assign(value, view);
      }
      next.instances.set(id, { revision, value });
      instanceRevisions.set(id, revision);
      instanceViews.set(id, value ? view : {});
    }
    const result = {
      status: 'committed', operationId: request.operationId,
      structureRevision: next.structure.revision, instanceRevisions, instanceViews,
    };
    if (abort) { abort = false; return { status: 'conflict' }; }
    Object.assign(project, next);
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
      const delivery = held;
      held = undefined;
      const transaction = queued.then(() => {
        if (request.projectId !== projectId) return { status: 'missing' };
        if (request.incarnation !== project.incarnation) return { status: 'conflict' };
        return commit(structuredClone(request));
      });
      queued = transaction.then(() => { delivery?.persisted.release(); });
      const result = await transaction;
      if (delivery) await delivery.reply.waiting;
      return structuredClone(result);
    }

    async readCommitOutcome(id, incarnation, operationId) {
      await queued;
      return id === projectId && incarnation === project.incarnation
        ? structuredClone(receipts.get(operationId) ?? null) : null;
    }
  }

  return {
    a: new ExternalAdapter(), b: new ExternalAdapter(), projectId, instanceIds, abortNext: () => { abort = true; },
    holdNextReply() {
      const persisted = barrier();
      const reply = barrier();
      held = { persisted, reply };
      return { persisted: persisted.waiting, release: reply.release };
    },
  };
}

function request(base, instances, structure) {
  return { projectId: base.projectId, incarnation: base.incarnation, operationId: uid(), instances, structure };
}

function change(base, instanceId, value) {
  return { instanceId, expectedRevision: base.instances.get(instanceId)?.revision ?? null, value };
}

for (const [name, fixture] of [['local IDB', localFixture], ['simulated external port', externalFixture]]) {
  suite('Revisioned adapter contract — ' + name, () => {
    test('a compare-only dependency can reject a write without altering either instance', async () => {
      const { a, b, projectId, instanceIds: [first, second] } = await fixture();
      const base = await a.readRevisionedProject(projectId);
      assertEqual((await b.commitProject(request(base, [change(base, first, { n: 1 })]))).status, 'committed');
      const staged = { ...request(base, [change(base, second, { n: 2 })]),
        expectedInstances: new Map([[first, base.instances.get(first).revision]]) };
      assertEqual((await a.commitProject(staged)).status, 'conflict');
      const actual = await b.readRevisionedProject(projectId);
      assertEqual(actual.instances.get(first).value.n, 1);
      assertEqual(actual.instances.get(second).value, base.instances.get(second).value);
    });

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

    test('recovers a held reply after a later commit on the same target', async () => {
      const { a, b, projectId, instanceIds: [id], holdNextReply } = await fixture();
      const base = await a.readRevisionedProject(projectId);
      const first = request(base, [change(base, id, { n: 1 })]);
      const delivery = holdNextReply();
      let replied = false;
      const original = a.commitProject(first).then(result => { replied = true; return result; });
      try {
        await Promise.race([delivery.persisted, original]);
        assertEqual(replied, false);
        const afterFirst = await b.readRevisionedProject(projectId);
        assertEqual((await b.commitProject(request(afterFirst, [change(afterFirst, id, { n: 2 })]))).status, 'committed');
        const receipt = await b.readCommitOutcome(projectId, base.incarnation, first.operationId);
        assertEqual(receipt.operationId, first.operationId);
        assertEqual(receipt.instanceRevisions.get(id), afterFirst.instances.get(id).revision);
        assertEqual((await a.commitProject(first)).instanceRevisions.get(id), receipt.instanceRevisions.get(id));
        assertDeepEqual((await b.readRevisionedProject(projectId)).instances.get(id).value, { n: 2 });
        assertEqual(replied, false);
      } finally {
        delivery.release();
      }
      assertEqual((await original).operationId, first.operationId);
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
      const { a, b, projectId, instanceIds: [left, right], abortNext } = await fixture();
      const base = await a.readRevisionedProject(projectId);
      const structure = { expectedRevision: base.structure.revision, value: { ...base.structure.value, dashboard: {} } };
      const failed = request(base, [change(base, left, { n: 3 }), change(base, right, { n: 4 })], structure);
      abortNext();
      assertEqual((await a.commitProject(failed)).status, 'conflict');
      const current = await b.readRevisionedProject(projectId);
      assertDeepEqual(current.structure, base.structure);
      assertDeepEqual(current.instances.get(left), base.instances.get(left));
      assertDeepEqual(current.instances.get(right), base.instances.get(right));
      assertEqual(await b.readCommitOutcome(projectId, base.incarnation, failed.operationId), null);
    });

    test('rejects invalid membership together with all instance writes', async () => {
      const { a, b, projectId, instanceIds: [id] } = await fixture();
      const base = await a.readRevisionedProject(projectId);
      const original = base.structure.value.phases.define;
      for (const item of [original[0], { instanceId: uid() }]) {
        const phases = { define: original, measure: [item] };
        const structure = { expectedRevision: base.structure.revision, value: { ...base.structure.value, phases } };
        const invalid = request(base, [change(base, id, { n: 3 })], structure);
        assertEqual((await a.commitProject(invalid)).status, 'conflict');
        assertEqual(await b.readCommitOutcome(projectId, base.incarnation, invalid.operationId), null);
      }
      const current = await b.readRevisionedProject(projectId);
      assertDeepEqual(current.structure, base.structure);
      assertDeepEqual(current.instances.get(id), base.instances.get(id));
    });

    test('rejects two changes to the same target', async () => {
      const { a, b, projectId, instanceIds: [id] } = await fixture();
      const base = await a.readRevisionedProject(projectId);
      const duplicate = request(base, [change(base, id, { n: 1 }), change(base, id, { n: 2 })]);
      assertEqual((await a.commitProject(duplicate)).status, 'conflict');
      assertDeepEqual((await b.readRevisionedProject(projectId)).instances.get(id), base.instances.get(id));
    });

    test('keeps the revision of an equivalent structure', async () => {
      const { a, projectId } = await fixture();
      const base = await a.readRevisionedProject(projectId);
      const result = await a.commitProject(request(base, [], {
        expectedRevision: base.structure.revision, value: structuredClone(base.structure.value),
      }));
      assertEqual(result.status, 'committed');
      assertEqual(result.structureRevision, base.structure.revision);
    });

    test('rejects a write to a read-only project', async () => {
      const { a, projectId, instanceIds: [id] } = await fixture(false);
      const base = await a.readRevisionedProject(projectId);
      assertEqual(base.writable, false);
      assertEqual((await a.commitProject(request(base, [change(base, id, { n: 1 })]))).status, 'read_only');
      assertDeepEqual((await a.readRevisionedProject(projectId)).instances.get(id), base.instances.get(id));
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

suite('Revisioned adapter timeout — local IDB', () => {
  test('revocation while IndexedDB opens prevents transaction submission', async () => {
    const { a, b, projectId, instanceIds: [id], holdNextDatabaseOpen } = await localFixture();
    const base = await a.readRevisionedProject(projectId);
    const edit = request(base, [change(base, id, { n: 1 })]);
    const gate = holdNextDatabaseOpen();
    let allowed = true;
    const pending = a.commitProject(edit, () => allowed ? null : 'cancelled');
    await gate.opened;
    allowed = false;
    gate.release();
    assertEqual((await pending).status, 'cancelled');
    assertEqual(await b.readCommitOutcome(projectId, base.incarnation, edit.operationId), null);
    assertEqual((await b.readRevisionedProject(projectId)).instances.get(id).value.n, 0);
  });

  test('returns unconfirmed when the IDB terminal event is withheld and reads the durable receipt', async () => {
    const { a, b, projectId, instanceIds: [id], holdNextReply } = await localFixture();
    const base = await a.readRevisionedProject(projectId);
    const edit = request(base, [change(base, id, { n: 1 })]);
    const delivery = holdNextReply();
    a._limit = 50;
    try {
      assertEqual((await a.commitProject(edit)).status, 'unconfirmed');
      a._limit = ANSWER_LIMIT;
      const receipt = await b.readCommitOutcome(projectId, base.incarnation, edit.operationId);
      assertEqual(receipt.operationId, edit.operationId);
      assertEqual((await a.commitProject(edit)).instanceRevisions.get(id), receipt.instanceRevisions.get(id));
    } finally {
      delivery.release();
    }
  });
});
