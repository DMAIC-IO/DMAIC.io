import { suite, test, assert, assertEqual, assertDeepEqual } from '../../test-utils.js';
import { RevisionedLocalAdapter } from '../../../js/core/storage/revisioned-local-adapter.js';
import { storageKeys } from '../../../js/core/storage/local-store.js';
import { uid } from '../../../js/core/uid.js';

const journal = prefix => storageKeys().filter(key => key.startsWith(`${prefix}unload:`));

/** A stored project and a write of it, as `flushSync` submits it at unload. */
async function fixture() {
  const prefix = `test-unload-${uid()}_`;
  const projectId = uid();
  const page = new RevisionedLocalAdapter(prefix);
  await page.replaceProjects([{ id: projectId, entry: { id: projectId, name: 'Unload', status: 'active', created: '', modified: '' },
    doc: { projectMeta: { name: 'Unload', cycle: 'dmaic' }, phases: { define: [{ instanceId: 'd1', moduleId: 'sipoc' }] },
      moduleStates: { d1: { n: 1 } } } }]);
  const base = await page.readRevisionedProject(projectId);
  const request = { projectId, incarnation: base.incarnation, operationId: uid(),
    structure: { expectedRevision: base.structure.revision,
      value: { ...base.structure.value, projectMeta: { ...base.structure.value.projectMeta, cycle: 'eightd' } } },
    expectedInstances: new Map([['d1', base.instances.get('d1').revision]]),
    instances: [{ instanceId: 'd1', expectedRevision: base.instances.get('d1').revision, value: { n: 2 } }] };
  /** The browser takes the page down before the transaction gets to write. */
  const tearDown = () => { page._store.commitSync = () => true; };
  return { prefix, projectId, page, base, request, tearDown };
}

suite('Unload journal', () => {
  test('the next start makes up for a write the browser dropped at unload', async () => {
    const { prefix, projectId, page, request, tearDown } = await fixture();
    tearDown();
    assert(page.commitProjectSync(request, () => {}));
    const stored = await new RevisionedLocalAdapter(prefix).readRevisionedProject(projectId);
    assertEqual(stored.structure.value.projectMeta.cycle, 'eightd');
    assertEqual(stored.instances.get('d1').value.n, 2);
    assertDeepEqual(journal(prefix), []);
  });

  test('a settled write leaves no journal and is not applied twice', async () => {
    const { prefix, projectId, page, request } = await fixture();
    const outcome = await new Promise(resolve => { page.commitProjectSync(request, resolve); });
    assertEqual(outcome.status, 'committed');
    assertDeepEqual(journal(prefix), []);
    const stored = await new RevisionedLocalAdapter(prefix).readRevisionedProject(projectId);
    assertEqual(stored.structure.revision, outcome.structureRevision);
  });

  test('a write that another tab has overtaken does not replace the newer value', async () => {
    const { prefix, projectId, page, base, request, tearDown } = await fixture();
    tearDown();
    page.commitProjectSync(request, () => {});
    // This tab was already open, so it does not replay the journal.
    const newer = { projectId, incarnation: base.incarnation, operationId: uid(),
      instances: [{ instanceId: 'd1', expectedRevision: base.instances.get('d1').revision, value: { n: 7 } }] };
    assertEqual((await page.commitProject(newer)).status, 'committed');
    const stored = await new RevisionedLocalAdapter(prefix).readRevisionedProject(projectId);
    assertEqual(stored.instances.get('d1').value.n, 7);
    assertEqual(stored.structure.value.projectMeta.cycle, 'dmaic');
    assertDeepEqual(journal(prefix), []);
  });

  test('an unreadable entry does not keep the store from opening', async () => {
    const { prefix, projectId } = await fixture();
    localStorage.setItem(`${prefix}unload:broken`, '{');
    const stored = await new RevisionedLocalAdapter(prefix).readRevisionedProject(projectId);
    assertEqual(stored.status, 'current');
    assertDeepEqual(journal(prefix), []);
  });
});
