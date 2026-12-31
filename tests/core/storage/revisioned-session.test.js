import { suite, test, assertEqual, assertDeepEqual } from '../../test-utils.js';
import { RevisionedSession } from '../../../js/core/storage/revisioned-session.js';
import { uid } from '../../../js/core/uid.js';

const structure = (...members) => ({ projectMeta: { name: 'P', cycle: 'dmaic' },
  phases: { define: members.map(([instanceId, moduleId]) => ({ instanceId, moduleId })) } });

/** A session of an empty project whose module schemas load on demand. */
function fixture() {
  const commits = [];
  const loaded = new Set();
  /** @type {Map<string, () => void>} */
  const loads = new Map();
  const adapter = {
    async commitProject(request) {
      commits.push(request);
      return { status: 'committed', operationId: request.operationId, structureRevision: uid(),
        instanceRevisions: new Map(request.instances.map(change => [change.instanceId, uid()])),
        instanceViews: new Map(request.instances.map(change => [change.instanceId, {}])) };
    },
    readCommitOutcome: async () => null,
    readRevisionedProject: async () => session.confirmed,
  };
  const session = new RevisionedSession({ status: 'current', projectId: 'p', incarnation: 'i', writable: true,
    structure: { revision: 'r0', value: structure() }, instances: new Map() }, adapter, {
    viewKeys: id => (loaded.has(id) ? [] : undefined),
    loadViewKeys: id => new Promise(resolve => { loads.set(id, () => { loaded.add(id); resolve(); }); }),
    normalize: value => value, publish() {}, confirmed() {}, status() {}, merge: () => null,
  });
  return { session, commits, loads };
}

suite('RevisionedSession — flush', () => {
  test('a module added while a schema loads is saved by the flush in progress', async () => {
    const { session, commits, loads } = fixture();
    session.stageStructure(structure(['a', 'sipoc']));
    session.stageInstance('a', { n: 1 });
    const flushed = session.flush(false);
    session.stageStructure(structure(['a', 'sipoc'], ['b', 'fmea']));
    session.stageInstance('b', { n: 2 });
    loads.get('sipoc')();
    // The second schema is asked for only by a drain that looks again.
    for (let i = 0; i < 20 && !loads.has('fmea'); i++) await Promise.resolve();
    loads.get('fmea')?.();
    await flushed;
    assertEqual(session.hasDrafts, false);
    assertDeepEqual(commits.flatMap(request => request.instances.map(change => change.instanceId)).sort(), ['a', 'b']);
  });
});
