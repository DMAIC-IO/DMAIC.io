/**
 * Core task pinTable (core/table-pin/pin-table-task.js): the choice is checked
 * against the table as it is now, in the language of the pin.
 */
import { suite, test, assertEqual, assertDeepEqual } from '../test-utils.js';
import { createCoreTasks } from '../../js/core/core-tasks.js';
import { createPinTableTask } from '../../js/core/table-pin/pin-table-task.js';
import { registerReader } from '../../js/core/source-reader.js';
import { createReactivity } from './fake-reactivity.js';

const DESCRIPTOR = {
  title: 'Indices',
  columns: [{ key: 'index', label: 'Index', type: 'text' }, { key: 'value', label: 'Value', type: 'numeric' }],
  rows: [['Cp', 1.5], ['Cpk', 1.3]],
};

function setup(descriptor = DESCRIPTOR) {
  const stateManager = { get: () => ({}), getModuleState: () => null };
  registerReader(stateManager, () => ({}), async () => false);
  const langs = [];
  const def = createPinTableTask({
    stateManager,
    instances: { list: () => [{ instanceId: 'src', moduleId: 'm', title: 'Shaft' }], withModel: async (_id, fn) => fn({}) },
    moduleRegistry: { loadTables: async () => ({ indices: () => descriptor }) },
    moduleResources: { loadTexts: async (_id, lang) => { langs.push(lang); } },
    i18n: { t: (k) => k, loadLanguage: async () => {}, tf: () => (k) => k },
  });
  const rx = createReactivity();
  const tasks = createCoreTasks({ defs: { pinTable: def }, reactive: rx.reactive, reactivity: rx, notify: () => {}, errorText: (e) => e.userText ?? 'failed' });
  const start = (choice) => tasks.start('pinTable', { sourceInstanceId: 'src', link: { table: 'indices', params: { a: 1 } }, lang: 'en', choice });
  return { start, langs };
}

suite('table-pin task', () => {
  test('returns the pin; heading and title come from the evaluated table', async () => {
    const { start, langs } = setup();
    const out = await start({ row: { index: 'Cpk' }, column: 'value' });
    assertEqual(out.status, 'done');
    assertDeepEqual(out.value, {
      source: 'src', table: 'indices', params: { a: 1 }, lang: 'en', title: 'Shaft',
      value: { column: 'value', label: 'Value', row: { index: 'Cpk' } },
    });
    assertDeepEqual(langs, ['en']);
    assertEqual((await start(null)).value.value, null, 'the whole table');
  });

  test('is rejected or fails when the value or the result is gone', async () => {
    const gone = await setup().start({ row: { index: 'Ppk' }, column: 'value' });
    assertEqual(gone.status === 'done', false);
    const empty = await setup(null).start(null);
    assertEqual(empty.status === 'done', false);
  });
});
