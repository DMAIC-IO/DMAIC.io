/**
 * Core task tableToWorksheet (core/table-export/to-worksheet.js): a table
 * descriptor becomes a new worksheet or a new sheet in an existing one,
 * written through the worksheet write builder.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../test-utils.js';
import { createCoreTasks } from '../../js/core/core-tasks.js';
import { createTableToWorksheetTask } from '../../js/core/table-export/to-worksheet.js';
import { createReactivity } from './fake-reactivity.js';
import { useStoredWorksheetReader } from '../helpers/worksheet-reader.js';
import { registerWorksheetReader } from '../../js/core/worksheet-columns.js';

const DESCRIPTOR = {
  title: 'Statistik',
  columns: [{ label: 'Kennzahl', type: 'text' }, { label: 'X', type: 'numeric' }],
  rows: [['n', 3], ['Mittelwert', 2]],
};

/** A store stub with one worksheet `ws1` (sheet "A") and the source `stats` in `data`. */
function fakeStore() {
  const phases = { data: [{ instanceId: 'ws1', moduleId: 'worksheet', order: 0 }, { instanceId: 'stats', moduleId: 'descriptive-stats', order: 1 }] };
  return {
    get(path) {
      if (path === 'phases') return phases;
      if (path.startsWith('phases.')) return phases[path.slice(7)];
      return undefined;
    },
    getModuleState: () => null,
  };
}

/**
 * Core task host around the task; `interact` records each stack and answers
 * with `answer(stack)`.
 */
function setup(answer) {
  const stacks = [];
  const notified = [];
  const instances = { interact: async (stack) => { stacks.push(stack); return answer(stack); } };
  const stateManager = fakeStore();
  useStoredWorksheetReader(stateManager);
  const def = createTableToWorksheetTask({ instances, stateManager, i18n: { t: (k) => k } });
  const rx = createReactivity();
  const host = createCoreTasks({ defs: { tableToWorksheet: def }, reactive: rx.reactive, reactivity: rx, notify: (m) => notified.push(m), errorText: () => 'failed' });
  return { host, stacks, notified };
}

const okNew = () => ({ ok: true, results: [
  { ok: true, id: 'ws', result: { instanceId: 'w9' } },
  { ok: true, id: null, result: { value: null } },
  { ok: true, id: 'write', result: { instanceId: 'w9', value: ['c1', 'c2'] } },
] });

const okSheet = () => ({ ok: true, results: [
  { ok: true, id: 'sheet', result: { instanceId: 'ws1', value: 'sheet_4' } },
  { ok: true, id: 'write', result: { instanceId: 'ws1', value: ['c1', 'c2'] } },
] });

const args = (extra = {}) => ({ sourceInstanceId: 'stats', descriptor: DESCRIPTOR, yesNo: ['Ja', 'Nein'], target: { kind: 'new' }, ...extra });

/** @param {object[]} stack @returns {object} the writeColumns call */
const writeOf = (stack) => stack.find((a) => a.method === 'writeColumns');

suite('table-export-to-worksheet', () => {
  test('new target writes a fresh worksheet named after the title', async () => {
    const { host, stacks } = setup(okNew);
    const out = await host.start('tableToWorksheet', args());
    assertDeepEqual(out, { status: 'done', value: { instanceId: 'w9', sheetId: 'sheet_1', sheetName: 'Statistik', created: true } });
    const [stack] = stacks;
    assertEqual(stack[0].op, 'module.add');
    assertEqual(stack[0].phase, 'data');
    const rename = stack.find((a) => a.method === 'renameSheet');
    assertEqual(rename.args[0].name, 'Statistik');
    const { columns } = writeOf(stack).args[0];
    assertDeepEqual(columns.map((c) => c.type), ['text', 'numeric']);
    assertDeepEqual(columns.map((c) => c.name), ['Kennzahl', 'X']);
    assertDeepEqual(columns[1].values, [3, 2]);
    assertTrue(stack.some((a) => a.method === 'removeRows'), 'fitRows');
  });

  test('sheet target writes addSheet into the given instance', async () => {
    const { host, stacks } = setup(okSheet);
    const out = await host.start('tableToWorksheet', args({ target: { kind: 'sheet', instanceId: 'ws1' } }));
    assertDeepEqual(out, { status: 'done', value: { instanceId: 'ws1', sheetId: 'sheet_4', sheetName: 'Statistik', created: false } });
    const [stack] = stacks;
    assertDeepEqual(stack.map((a) => a.method), ['addSheet', 'writeColumns']);
    assertEqual(stack[0].instance, 'ws1');
    assertDeepEqual(stack[0].args, [{ name: 'Statistik' }]);
  });

  test('booleans become yes/no text', async () => {
    const { host, stacks } = setup(okNew);
    const descriptor = { title: 'B', columns: [{ label: 'OK' }], rows: [[true], [false]] };
    await host.start('tableToWorksheet', args({ descriptor }));
    const [column] = writeOf(stacks[0]).args[0].columns;
    assertDeepEqual(column.values, ['Ja', 'Nein']);
    assertEqual(column.type, 'text');
  });

  test('invalid descriptor fails before any write', async () => {
    const { host, stacks } = setup(okNew);
    const descriptor = { title: 'X', columns: [{ label: 'A' }], rows: [[1, 2]] };
    const out = await host.start('tableToWorksheet', args({ descriptor }));
    assertEqual(out.status, 'failed');
    assertEqual(stacks.length, 0);
  });

  test('rejected stack fails with a translated message and leaves nothing', async () => {
    const { host, stacks } = setup(() => ({ ok: false, error: 'validation_failed', index: 0, cause: { error: 'unknown_instance' } }));
    const warn = console.warn;
    console.warn = () => {};
    let out;
    try {
      out = await host.start('tableToWorksheet', args({ target: { kind: 'sheet', instanceId: 'gone' } }));
    } finally { console.warn = warn; }
    assertEqual(out.status, 'failed');
    assertEqual(out.error.message, 'worksheet.appendTargetUnknown');
    assertEqual(stacks.length, 1);
  });

  test('duplicate column labels become unique, empty labels stay empty', async () => {
    const { host, stacks } = setup(okNew);
    const descriptor = { title: 'D', columns: [{ label: 'X' }, { label: 'X' }, { label: '' }, { label: '' }, { label: 'X' }], rows: [[1, 2, 3, 4, 5]] };
    await host.start('tableToWorksheet', args({ descriptor }));
    const { columns } = writeOf(stacks[0]).args[0];
    assertDeepEqual(columns.map((c) => c.name), ['X', 'X (2)', '', '', 'X (3)']);
  });

  test('instances.list/read reach the commit: an unloaded worksheet is read before addSheet', async () => {
    const stacks = [];
    const reads = [];
    let loaded = false;
    const stateManager = fakeStore();
    registerWorksheetReader(stateManager, () => {
      if (!loaded) throw Object.assign(new Error('not_loaded'), { code: 'not_loaded' });
      return { sheets: [] };
    });
    const instances = {
      interact: async (stack) => { stacks.push(stack); return okSheet(); },
      list: () => [{ instanceId: 'ws1', moduleId: 'worksheet', phase: 'data', title: '' }],
      read: async (id) => { reads.push(id); loaded = true; return {}; },
    };
    const def = createTableToWorksheetTask({ instances, stateManager, i18n: { t: (k) => k } });
    const rx = createReactivity();
    const host = createCoreTasks({ defs: { tableToWorksheet: def }, reactive: rx.reactive, reactivity: rx, notify: () => {}, errorText: () => 'failed' });
    const out = await host.start('tableToWorksheet', args({ target: { kind: 'sheet', instanceId: 'ws1' } }));
    assertEqual(out.status, 'done');
    assertDeepEqual(reads, ['ws1']);
  });

  test('args are copied before the first await', async () => {
    const { host, stacks } = setup(okNew);
    const descriptor = JSON.parse(JSON.stringify(DESCRIPTOR));
    const running = host.start('tableToWorksheet', args({ descriptor }));
    descriptor.rows[0][1] = 99;
    descriptor.title = 'Anders';
    await running;
    assertDeepEqual(writeOf(stacks[0]).args[0].columns[1].values, [3, 2]);
    assertEqual(stacks[0].find((a) => a.method === 'renameSheet').args[0].name, 'Statistik');
  });
});
