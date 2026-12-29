/**
 * Core task snapshotTable (core/table-snapshot/snapshot-table-task.js):
 * evaluates a table in a given language, writes nothing.
 */
import { suite, test, assertEqual, assertDeepEqual } from '../test-utils.js';
import { createCoreTasks } from '../../js/core/core-tasks.js';
import { createSnapshotTableTask } from '../../js/core/table-snapshot/snapshot-table-task.js';
import { registerReader } from '../../js/core/source-reader.js';
import { createReactivity } from './fake-reactivity.js';

const DESCRIPTOR = { title: 'T', columns: [{ key: 'k', label: 'K', type: 'text' }], rows: [['a']] };

function setup(descriptor) {
  const stateManager = { get: () => ({}), getModuleState: () => null };
  registerReader(stateManager, () => ({}), async () => false);
  const seen = [];
  const def = createSnapshotTableTask({
    stateManager,
    instances: { list: () => [{ instanceId: 'src', moduleId: 'm', title: 'Shaft' }], withModel: async (_id, fn) => fn({}) },
    moduleRegistry: { loadTables: async () => ({ indices: ({ params }) => { seen.push(params); return descriptor; } }) },
    moduleResources: { loadTexts: async (_id, lang) => { seen.push(lang); } },
    i18n: { t: (k) => k, loadLanguage: async () => {}, tf: () => (k) => k },
  });
  const rx = createReactivity();
  const tasks = createCoreTasks({ defs: { snapshotTable: def }, reactive: rx.reactive, reactivity: rx, notify: () => {}, errorText: (e) => e.userText ?? 'failed' });
  return { seen, start: () => tasks.start('snapshotTable', { sourceInstanceId: 'src', link: { table: 'indices', params: { q: 1 } }, lang: 'en' }) };
}

suite('table-snapshot task', () => {
  test('returns the table evaluated with the parameters in the language asked for', async () => {
    const f = setup(DESCRIPTOR);
    const out = await f.start();
    assertEqual(out.status, 'done');
    assertDeepEqual(out.value, DESCRIPTOR);
    assertDeepEqual(f.seen, ['en', { q: 1 }]);
  });

  test('no result or no rows: not done', async () => {
    for (const d of [null, { ...DESCRIPTOR, rows: [] }]) assertEqual((await setup(d).start()).status === 'done', false);
  });
});
