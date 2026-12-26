/**
 * Remembered table states on the api (core/api/api-table-states.js), through
 * the runtime and with the real store: `tableState.list`, `.compare`,
 * `.remember`, `.rename`, `.remove`.
 * Spec: docs/superpowers/specs/2026-12-25-table-totals-small-numbers-agent-states-design.md
 */
import { suite, test, assertDeepEqual, assertEqual, assertTrue } from '../../test-utils.js';
import { createApiRuntime } from '../../../js/core/api/api-runtime.js';
import { MAX_LISTED } from '../../../js/core/api/api-table-states.js';
import { OPS } from '../../../js/core/api/api-contract.js';
import { EventBus } from '../../../js/core/event-bus.js';
import { registerReader } from '../../../js/core/source-reader.js';
import { StateManager } from '../../../js/core/state-manager.js';
import { MAX_CHARS, MAX_NAME, SNAPSHOTS_KEY } from '../../../js/core/table-snapshot/snapshots.js';

const COLUMNS = [{ key: 'item', label: 'Item', type: 'text' }, { key: 'value', label: 'Value', type: 'numeric' }];
const DEFS = [{ id: 'shop', phase: 'measure' }, { id: 'plain', phase: 'measure' }];

/**
 * A runtime on a project with the instance `a` of a module with two tables:
 * `all`, and `part`, which depends on a group.
 */
function setup({ answer = async () => true, groups = ['x', 'y'] } = {}) {
  const sm = new StateManager(new EventBus());
  sm.set('phases.measure', [{ instanceId: 'a', moduleId: 'shop', order: 0 }, { instanceId: 'b', moduleId: 'plain', order: 1 }]);
  registerReader(sm, () => ({}), async () => false);
  const world = { rows: [['Cp', 1.5], ['Cpk', 1.3]], rowId: undefined, completed: false, lang: 'de', groups, asked: [] };
  sm.isCompleted = () => world.completed;
  const table = (rows) => (rows ? { title: 'Indices', columns: COLUMNS, rows, ...(world.rowId ? { rowId: world.rowId } : {}) } : null);
  const i18n = {
    getLanguage: () => world.lang,
    exists: () => false,
    loadLanguage: async () => {},
    tf: () => (/** @type {string} */ k) => k,
    t: (/** @type {string} */ key, /** @type {any} */ p) => (p ? `${key}|${Object.values(p).join(',')}` : key),
  };
  const runtime = createApiRuntime({
    stateManager: sm, i18n, appVersion: '1', registry: {}, getHelp: async () => null,
    moduleResources: { loadTexts: async () => {} },
    moduleRegistry: {
      getAll: () => DEFS, get: (/** @type {string} */ id) => DEFS.find((d) => d.id === id), getActiveCycle: () => 'dmaic',
      loadTables: async (/** @type {string} */ id) => (id === 'shop' ? {
        all: () => table(world.rows),
        part: (/** @type {any} */ { params }) => table(world.groups.includes(params.group) ? [[params.group, 1]] : null),
      } : null),
      loadTableSelections: async () => ({ part: () => world.groups.map((group) => ({ params: { group }, suffix: `Group ${group}` })) }),
    },
    instances: {
      list: () => [{ instanceId: 'a', moduleId: 'shop', title: 'Shop' }, { instanceId: 'b', moduleId: 'plain', title: 'Plain' }],
      withModel: async (/** @type {string} */ _id, /** @type {any} */ fn) => fn({}),
    },
    consent: { ensure: async () => ({ ok: true }) },
    host: {
      isCompleted: () => world.completed, getCurrentView: () => null, isMounted: () => false, isDisplayed: () => true, settle: async () => {},
      confirmDelete: async (/** @type {string} */ message) => { world.asked.push(message); return answer(world, sm); },
      restoreInstance: async () => {}, applyLiveState: () => {}, removeInstance: async () => true,
    },
  });
  const run = async (/** @type {any} */ action) => {
    const out = await runtime.interact(action);
    return out.results?.at(-1)?.result ?? out.results?.at(-1) ?? out.cause ?? out;
  };
  const stored = () => sm.get('phases.measure')[0][SNAPSHOTS_KEY];
  return { sm, world, runtime, run, stored };
}
const act = (/** @type {string} */ op, rest = {}) => ({ op: `tableState.${op}`, instance: 'a', table: 'all', ...rest });

/** Every key of a value is declared in its result shape, and the other way round. */
function matches(/** @type {any} */ shape, /** @type {any} */ value, path = '') {
  if (shape === 'any') return;
  if (Array.isArray(shape)) { value.forEach((/** @type {any} */ v, /** @type {number} */ i) => matches(shape[0], v, `${path}.${i}`)); return; }
  if (shape.$nullable) { if (value !== null) matches(shape.$nullable, value, path); return; }
  if (typeof shape === 'string') { assertEqual(typeof value, shape, path); return; }
  assertDeepEqual(Object.keys(value).sort(), Object.keys(shape).sort(), path);
  for (const k of Object.keys(shape)) matches(shape[k], value[k], `${path}.${k}`);
}

suite('api tableState: list and remember', () => {
  test('lists tables, selections and states; no states is an empty list', async () => {
    const { run } = setup();
    const out = await run({ op: 'tableState.list', instance: 'a' });
    assertDeepEqual(out, {
      instanceId: 'a', module: 'shop',
      tables: [
        { table: 'all', selectionCount: 1, selections: [{ params: {}, name: null }], states: [] },
        { table: 'part', selectionCount: 2, selections: [{ params: { group: 'x' }, name: 'Group x' }, { params: { group: 'y' }, name: 'Group y' }], states: [] },
      ],
    });
    assertDeepEqual((await run({ op: 'tableState.list', instance: 'b' })).tables, []);
  });

  test('remembers a state next to the earlier ones, with a trimmed name, without a reading before', async () => {
    const { run } = setup();
    const first = await run(act('remember', { name: '  before  ' }));
    assertDeepEqual([first.name, first.table, first.params, first.lang, first.title, first.rowCount], ['before', 'all', {}, 'de', 'Indices', 2]);
    const second = await run(act('remember'));
    assertEqual(second.name, null);
    const [all] = (await run({ op: 'tableState.list', instance: 'a', table: 'all' })).tables;
    assertDeepEqual(all.states.map((/** @type {any} */ s) => s.state).sort(), [first.state, second.state].sort());
  });

  test('what is stored is a copy: later changes of the table do not reach it', async () => {
    const { run, world, stored } = setup();
    await run(act('remember'));
    world.rows[0][1] = 9;
    assertEqual(stored().all[0].rows[0][1], 1.5);
  });

  test('a table with selections: one has to be named and has to exist', async () => {
    const { run, stored } = setup();
    const part = (/** @type {any} */ params) => run(act('remember', { table: 'part', ...params }));
    for (const params of [{}, { params: { group: 'z' } }, { params: {} }]) {
      const out = await part(params);
      assertDeepEqual([out.error, out.available], ['unknown_table', [{ group: 'x' }, { group: 'y' }]]);
    }
    assertEqual(stored(), undefined);
    assertEqual((await part({ params: { group: 'y' } })).rowCount, 1);
    assertEqual(stored()['part:{"group":"y"}'][0].suffix, 'Group y');
    assertEqual((await setup({ groups: ['x'] }).run(act('remember', { table: 'part' }))).params.group, 'x', 'the only selection needs no params');
  });

  test('a selection that is gone stays reachable through its state', async () => {
    const { run, world } = setup();
    const { state } = await run(act('remember', { table: 'part', params: { group: 'x' } }));
    world.groups = ['y'];
    const part = { table: 'part', params: { group: 'x' }, state };
    assertEqual((await run(act('compare', part))).message, 'common.tableExport.snapshot.noResult');
    assertEqual((await run(act('rename', { ...part, name: 'old' }))).name, 'old');
    assertEqual((await run(act('remove', part))).removed, true);
  });

  test('many selections are counted only, until their table is named', async () => {
    const { run } = setup({ groups: Array.from({ length: MAX_LISTED + 1 }, (_, i) => `g${i}`) });
    const part = (/** @type {any} */ out) => out.tables.find((/** @type {any} */ x) => x.table === 'part');
    const short = part(await run({ op: 'tableState.list', instance: 'a' }));
    assertDeepEqual([short.selectionCount, short.selections], [MAX_LISTED + 1, []]);
    assertEqual(part(await run({ op: 'tableState.list', instance: 'a', table: 'part' })).selections.length, MAX_LISTED + 1);
    assertEqual((await run(act('remember', { table: 'part' }))).available.length, MAX_LISTED);
  });

  test('refused: long name, no result, too large, unknown table and instance; nothing is stored', async () => {
    const { run, world, stored } = setup();
    const long = await run(act('remember', { name: 'n'.repeat(MAX_NAME + 1) }));
    assertDeepEqual([long.error, long.param], ['op_failed', 'name']);
    const unknown = await run(act('remember', { table: 'nope' }));
    assertDeepEqual([unknown.error, unknown.available], ['unknown_table', ['all', 'part']]);
    assertEqual((await run(act('remember', { instance: 'nope' }))).error, 'unknown_instance');
    world.rows = [];
    assertEqual((await run(act('remember'))).message, 'common.tableExport.snapshot.noResult');
    world.rows = [['x'.repeat(MAX_CHARS), 1]];
    assertEqual((await run(act('remember'))).message, 'common.tableExport.snapshot.tooLarge');
    assertEqual(stored(), undefined);
  });

  test('damaged entries of an edited file are left out', async () => {
    const { run, sm } = setup();
    await run(act('remember'));
    const [a, b] = sm.get('phases.measure');
    sm.set('phases.measure', [{ ...a, [SNAPSHOTS_KEY]: { ...a[SNAPSHOTS_KEY], part: 'x', nope: [null, 3], 'part:{}': [{ table: 1 }] } }, b]);
    const { tables } = await run({ op: 'tableState.list', instance: 'a' });
    assertDeepEqual(tables.map((/** @type {any} */ x) => x.states.length), [1, 0]);
  });
});

suite('api tableState: compare', () => {
  test('raw values of changed, new and gone rows; the same rows are left out', async () => {
    const { run, world } = setup();
    const { state } = await run(act('remember'));
    assertDeepEqual((await run(act('compare', { state }))).rows, []);
    world.rows = [['Cp', 1.75], ['Pp', 1.1]];
    const out = await run(act('compare', { state }));
    assertDeepEqual(out.counts, { values: 1, rowsAdded: 1, rowsRemoved: 1, columnsAdded: 0, columnsRemoved: 0 });
    assertDeepEqual(out.rows, [
      { name: ['Cp'], state: 'changed', cells: [{ column: 'value', before: 1.5, after: 1.75 }] },
      { name: ['Pp'], state: 'added', cells: [{ column: 'value', before: null, after: 1.1 }] },
      { name: ['Cpk'], state: 'removed', cells: [{ column: 'value', before: 1.3, after: null }] },
    ]);
  });

  test('rows named differently now cannot be compared; an unknown state names the known ones', async () => {
    const { run, world } = setup();
    const { state } = await run(act('remember'));
    const unknown = await run(act('compare', { state: 'nope' }));
    assertDeepEqual([unknown.error, unknown.available], ['unknown_state', [state]]);
    world.rowId = ['value'];
    const out = await run(act('compare', { state }));
    assertEqual(out.error, 'op_failed');
    assertTrue(out.message.startsWith('common.tableExport.snapshot.otherRows'));
  });

  test('answers have the declared shape', async () => {
    const { run, world } = setup();
    const remembered = await run(act('remember', { name: 'n' }));
    const { state } = remembered;
    matches(OPS['tableState.remember'].result, remembered);
    world.rows = [['Cp', 2], ['Pp', 1], ['Q', 1], ['Q', 2]];
    const compared = await run(act('compare', { state }));
    assertDeepEqual(compared.ambiguous, [['Q']]);
    matches(OPS['tableState.compare'].result, compared);
    matches(OPS['tableState.list'].result, await run({ op: 'tableState.list', instance: 'a' }));
    matches(OPS['tableState.rename'].result, await run(act('rename', { state, name: 'm' })));
    matches(OPS['tableState.remove'].result, await run(act('remove', { state })));
  });

  test('a stack can refer to the selection and state of an earlier action', async () => {
    const { runtime } = setup();
    const out = await runtime.interact([
      { op: 'tableState.list', id: 'l', instance: 'a' },
      { op: 'tableState.remember', id: 'r', instance: 'a', table: 'part', params: { $from: 'l', path: 'tables.1.selections.0.params' } },
      { op: 'tableState.compare', instance: 'a', table: 'part', params: { $from: 'r', path: 'params' }, state: { $from: 'r', path: 'state' } },
    ]);
    assertEqual(out.ok, true, JSON.stringify(out));
  });
});

suite('api tableState: rename and remove', () => {
  test('an empty name removes the name', async () => {
    const { run } = setup();
    const { state } = await run(act('remember', { name: 'a' }));
    assertEqual((await run(act('rename', { state, name: ' b ' }))).name, 'b');
    assertEqual((await run(act('rename', { state, name: '' }))).name, null);
    assertEqual((await run(act('rename', { state, name: 'n'.repeat(MAX_NAME + 1) }))).param, 'name');
  });

  test('removing asks the user and names table and state', async () => {
    const { run, world, stored } = setup();
    const { state } = await run(act('remember', { name: 'before' }));
    assertDeepEqual(await run(act('remove', { state })), { instanceId: 'a', state, removed: true });
    assertEqual(world.asked.length, 1);
    assertTrue(/Indices/.test(world.asked[0]) && /before/.test(world.asked[0]), world.asked[0]);
    assertEqual(stored(), undefined);
  });

  test('declined: nothing changes', async () => {
    const { run, stored } = setup({ answer: async () => false });
    const { state } = await run(act('remember'));
    assertEqual((await run(act('remove', { state }))).error, 'user_declined');
    assertEqual(stored().all.length, 1);
  });

  test('completed or gone while the question was open: refused', async () => {
    const closing = setup({ answer: async (world) => { world.completed = true; return true; } });
    const { state } = await closing.run(act('remember'));
    assertEqual((await closing.run(act('remove', { state }))).error, 'project_completed');
    assertEqual(closing.stored().all.length, 1);
    const gone = setup({ answer: async (_world, sm) => { sm.set('phases.measure', [{ instanceId: 'a', moduleId: 'shop', order: 0 }]); return true; } });
    const other = await gone.run(act('remember'));
    assertEqual((await gone.run(act('remove', { state: other.state }))).error, 'unknown_state');
  });

  test('a later failure takes the states back', async () => {
    const { runtime, stored } = setup();
    const out = await runtime.interact([act('remember'), act('compare', { state: 'nope' })]);
    assertDeepEqual([out.ok, out.rolledBack], [false, true]);
    assertEqual(stored(), undefined);
  });

  test('completed project: reading works, writing is refused before anything is asked', async () => {
    const { run, world } = setup();
    const { state } = await run(act('remember'));
    world.completed = true;
    assertEqual((await run({ op: 'tableState.list', instance: 'a' })).tables[0].states.length, 1);
    assertDeepEqual((await run(act('compare', { state }))).rows, []);
    for (const action of [act('remember'), act('rename', { state, name: 'x' }), act('remove', { state })]) {
      assertEqual((await run(action)).error, 'project_completed');
    }
    assertDeepEqual(world.asked, []);
  });
});
