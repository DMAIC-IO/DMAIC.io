/**
 * Core task linkTable (core/table-link/link-table-task.js): the current table
 * becomes locked columns of a new sheet, written as one stack.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../test-utils.js';
import { createCoreTasks } from '../../js/core/core-tasks.js';
import { createLinkTableTask } from '../../js/core/table-link/link-table-task.js';
import { readLink } from '../../js/core/table-link/link-meta.js';
import { WorksheetModel } from '../../js/modules/worksheet/domain/model.js';
import { createReactivity } from './fake-reactivity.js';
import { registerReader } from '../../js/core/source-reader.js';

const DESCRIPTOR = {
  title: 'Statistik',
  columns: [{ key: 'name', label: 'Kennzahl', type: 'text' }, { key: 'x', label: 'X', type: 'numeric', role: 'continuous' }],
  rows: [['n', 3], ['Mittelwert', 2]],
};

function setup(descriptor = DESCRIPTOR) {
  const stacks = [];
  const stateManager = {
    get: (path) => {
      const phases = { data: [{ instanceId: 'ws1', moduleId: 'worksheet', order: 0 }, { instanceId: 'src', moduleId: 'stats', order: 1 }] };
      if (path === 'phases') return phases;
      return path.startsWith('phases.') ? phases[path.slice(7)] : undefined;
    },
    getModuleState: () => null,
  };
  registerReader(stateManager, () => ({ sheets: [] }), async () => false);
  const instances = {
    list: () => [{ instanceId: 'src', moduleId: 'stats', title: 'Stichprobe' }],
    withModel: async (_id, fn) => fn({}),
    interact: async (stack) => {
      stacks.push(stack);
      const own = stack.some((a) => a.op === 'module.add')
        ? { ok: true, id: 'ws', result: { instanceId: 'w9' } }
        : { ok: true, id: 'sheet', result: { instanceId: 'ws1', value: 'sheet_4' } };
      return { ok: true, results: [own, { ok: true, id: 'write', result: { instanceId: 'w9', value: ['c1', 'c2'] } }] };
    },
  };
  const texts = [];
  const def = createLinkTableTask({
    stateManager, instances,
    moduleRegistry: { loadTables: async () => ({ stats: () => descriptor }) },
    moduleResources: { loadTexts: async (id, lang) => { texts.push([id, lang]); } },
    i18n: { t: (k) => k, loadLanguage: async () => {}, tf: () => (k) => k },
  });
  const rx = createReactivity();
  const host = createCoreTasks({ defs: { linkTable: def }, reactive: rx.reactive, reactivity: rx, notify: () => {}, errorText: () => 'failed' });
  const start = (extra = {}) => host.start('linkTable', {
    sourceInstanceId: 'src', link: { table: 'stats', params: {} }, lang: 'en', target: { kind: 'new' }, ...extra,
  });
  return { start, stacks, texts };
}

const metasOf = (stack) => stack.filter((a) => a.method === 'setColumnMeta').map((a) => a.args[0].meta);

suite('table-link task', () => {
  test('writes one stack; every column carries the link', async () => {
    const { start, stacks, texts } = setup();
    const out = await start({ link: { table: 'stats', params: { q: 1 } } });
    assertEqual(out.status, 'done');
    assertEqual(stacks.length, 1);
    const links = metasOf(stacks[0]).map((meta) => readLink({ meta }));
    assertDeepEqual(links.map((l) => l.key), ['name', 'x']);
    const { id, ...ref } = links[0].ref;
    assertDeepEqual(ref, { source: 'src', table: 'stats', params: { q: 1 }, lang: 'en', totals: [] });
    assertTrue(id.length > 0);
    assertEqual(links[1].ref.id, id, 'one id per link');
    assertEqual(metasOf(stacks[0])[0].managedBy, 'Stichprobe');
    assertDeepEqual(texts, [['stats', 'en']]);
    assertTrue(stacks[0].some((a) => a.method === 'setColumnRole' && a.args[0].role === 'continuous'), 'role');
  });

  test('beyond the start columns of the sheet, whole numbers get the shortest form', async () => {
    const keys = ['c1', 'c2', 'c3', 'c4', 'c5', 'whole', 'mixed', 'empty', 'words'];
    const { start, stacks } = setup({
      title: 'Wide', columns: keys.map((key) => ({ key, label: key, type: key === 'words' ? 'text' : 'numeric' })),
      rows: [[1, 1, 1, 1, 1, 280, 280, null, 'x'], [2, 2, 2, 2, 2, null, 0.5, null, 'y']],
    });
    for (const target of [{ kind: 'new' }, { kind: 'sheet', instanceId: 'ws1' }]) {
      await start({ target });
      const model = WorksheetModel.fromJSON({ sheets: [{ id: 's1', name: 'S' }], activeSheetId: 's1', sheetCounter: 1 });
      const sheetId = model.addSheet({ name: 'New' });
      const blankRoles = model.sheetById(sheetId).columns.map((c) => c.role);
      model.writeColumns({ sheetId, columns: stacks.at(-1).find((a) => a.method === 'writeColumns').args[0].columns });
      const { columns } = model.sheetById(sheetId);
      assertDeepEqual(columns.map((c) => c.name), keys);
      assertDeepEqual(columns.map((c) => c.format.decimals ?? null), [null, null, null, null, null, null, 6, 6, null], target.kind);
      assertDeepEqual(columns.slice(0, 5).map((c) => c.role), blankRoles, 'a link does not fix the role of a start column');
    }
  });

  test('names the sheet after the title, with the suffix if there is one', async () => {
    const { start, stacks } = setup();
    await start();
    await start({ link: { table: 'stats', params: {}, suffix: 'Nord' }, target: { kind: 'sheet', instanceId: 'ws1' } });
    assertEqual(stacks[0].find((a) => a.method === 'renameSheet').args[0].name, 'Statistik');
    assertEqual(stacks[1].find((a) => a.method === 'addSheet').args[0].name, 'Statistik – Nord');
  });

  test('the suffix is no part of the stored link', async () => {
    const { start, stacks } = setup();
    await start({ link: { table: 'stats', params: {}, suffix: 'Nord' } });
    assertTrue(!metasOf(stacks[0])[0].managedRef.includes('Nord'));
  });

  test('a chart is part of the same stack, after the link', async () => {
    const { start, stacks } = setup();
    const chart = { module: 'bar', x: 'name', y: 'x' };
    assertEqual((await start({ chart })).status, 'done');
    await start({ chart, target: { kind: 'sheet', instanceId: 'ws1' } });
    assertEqual(stacks.length, 2);
    const refOf = (stack) => stack.at(-1).values.datasets[0].y;
    assertEqual(stacks[0].at(-2).module, 'bar');
    assertDeepEqual(refOf(stacks[0]), {
      instanceId: { $from: 'ws', path: 'instanceId' }, sheetId: 'sheet_1', columnId: { $from: 'write', path: 'value.1' },
    });
    assertDeepEqual(refOf(stacks[1]), {
      instanceId: 'ws1', sheetId: { $from: 'sheet', path: 'value' }, columnId: { $from: 'write', path: 'value.1' },
    });
  });

  test('a chart on a column that is gone writes nothing', async () => {
    const { start, stacks } = setup();
    const out = await start({ chart: { module: 'bar', x: 'name', y: 'gone' } });
    assertEqual(out.status, 'failed');
    assertEqual(stacks.length, 0);
  });

  test('without a result nothing is written', async () => {
    const { start, stacks } = setup(null);
    const out = await start();
    assertEqual(out.status, 'failed');
    assertEqual(stacks.length, 0);
  });
});
