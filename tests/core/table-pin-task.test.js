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

function setup(descriptor = DESCRIPTOR, states = []) {
  const phases = { measure: [{ instanceId: 'src', moduleId: 'm', tableSnapshots: { 'indices:{"a":1}': states } }] };
  const stateManager = { get: (p) => (p === 'phases' ? phases : {}), getModuleState: () => null };
  registerReader(stateManager, () => ({}), async () => false);
  const langs = [];
  const def = createPinTableTask({
    stateManager,
    instances: { list: () => [{ instanceId: 'src', moduleId: 'm', title: 'Shaft' }], withModel: async (_id, fn) => fn({}) },
    moduleRegistry: { loadTables: async () => ({ indices: ({ t }) => (typeof descriptor === 'function' ? descriptor(t) : descriptor) }) },
    moduleResources: { loadTexts: async (_id, lang) => { langs.push(lang); } },
    i18n: { t: (k) => k, loadLanguage: async () => {}, tf: (_prefix, lang) => (k) => `${k}.${lang}` },
  });
  const rx = createReactivity();
  const tasks = createCoreTasks({ defs: { pinTable: def }, reactive: rx.reactive, reactivity: rx, notify: () => {}, errorText: (e) => e.userText ?? 'failed' });
  const start = (choice, compare) => tasks.start('pinTable', { sourceInstanceId: 'src', link: { table: 'indices', params: { a: 1 } }, lang: 'en', choice, compare });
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

  test('with a state the pin takes its language, row and heading included', async () => {
    const build = (t) => ({ ...DESCRIPTOR, columns: [DESCRIPTOR.columns[0], { ...DESCRIPTOR.columns[1], label: t('value') }], rows: [[t('cp'), 1.5], [t('cpk'), 1.3]] });
    const state = (lang, rows) => ({
      ...build((k) => `${k}.${lang}`), rows, id: 's1', table: 'indices', params: { a: 1 }, lang, date: '2026-12-25T12:00:00.000Z', rowId: ['index'],
    });
    const choice = { row: { index: 'cpk.en' }, column: 'value' };
    const { value: pin } = await setup(build, [state('de', [['cpk.de', 1.1]])]).start(choice, 's1');
    assertDeepEqual([pin.lang, pin.value, pin.compare], ['de', { column: 'value', label: 'value.de', row: { index: 'cpk.de' } }, { id: 's1', date: '2026-12-25T12:00:00.000Z' }]);
    const whole = (await setup(build, [state('en', [['cp.en', 1]])]).start(null, 's1')).value;
    assertDeepEqual([whole.value, whole.lang, whole.compare.id], [null, 'en', 's1']);

    const reason = async (f, id = 's1') => (await f.start(choice, id)).status;
    assertEqual(await reason(setup(build, [state('en', [['cp.en', 1]])])), 'failed', 'the state does not have the row');
    assertEqual(await reason(setup(build, []), 's1'), 'failed', 'the state is gone');
    // Sorted by name, the places differ between the languages.
    const sorted = (t) => { const d = build(t); return t('x') === 'x.de' ? { ...d, rows: [...d.rows].reverse() } : d; };
    assertEqual(await reason(setup(sorted, [state('de', [['cpk.de', 1.1]])])), 'failed', 'the row cannot be found for certain');
  });

  test('is rejected or fails when the value or the result is gone', async () => {
    const gone = await setup().start({ row: { index: 'Ppk' }, column: 'value' });
    assertEqual(gone.status === 'done', false);
    const empty = await setup(null).start(null);
    assertEqual(empty.status === 'done', false);
  });
});
