/**
 * Total rows of a linkable table: marked in the descriptor, remembered by the
 * link, left out by the charts.
 */
import { suite, test, assertEqual, assertDeepEqual, assertThrows, assertTrue } from '../test-utils.js';
import { checkTableDescriptor, withTotals } from '../../js/core/table-export/descriptor.js';
import { linkMeta, linkTotals, readLink } from '../../js/core/table-link/link-meta.js';
import { planLinkUpdate } from '../../js/core/table-link/link-plan.js';
import { chartChoices } from '../../js/core/table-link/chart-stack.js';
import { sourceColumns, withoutTotals } from '../../js/core/source-columns.js';

const COLUMNS = [{ key: 'name', label: 'Name', type: 'text' }, { key: 'n', label: 'N', type: 'numeric' }];
const table = (rows, totals = []) => ({ title: 'T', columns: COLUMNS, ...withTotals(rows, totals) });
const REF = { id: 'l1', source: 'b1', table: 'stats', params: {}, lang: 'de' };

suite('total rows: descriptor', () => {
  test('withTotals appends the totals and marks them', () => {
    assertDeepEqual(withTotals([['A', 1]], [['Total', 1], ['Payback', 2]]), { rows: [['A', 1], ['Total', 1], ['Payback', 2]], totalRows: [1, 2] });
    assertDeepEqual(withTotals([['A', 1]], []), { rows: [['A', 1]] });
  });

  test('checkTableDescriptor keeps them and rejects what is no row', () => {
    assertDeepEqual(checkTableDescriptor(table([['A', 1]], [['Total', 1]])).totalRows, [1]);
    assertTrue(!('totalRows' in checkTableDescriptor(table([['A', 1]]))));
    for (const totalRows of [[1], [-1], [0.5], ['0'], [0, 0], 0]) {
      assertThrows(() => checkTableDescriptor({ ...table([['A', 1]]), totalRows }), /totalRows/, JSON.stringify(totalRows));
    }
  });
});

suite('total rows: link', () => {
  const column = (meta) => ({ id: 'c1', name: 'Name', type: 'text', meta, values: ['A', 'Total'] });
  const plan = (meta, descriptor, state = 'ok') => planLinkUpdate({
    instanceId: 'ws', sheetId: 's', columns: [column(meta), { ...column(linkMeta(readLink({ meta }).ref, 'n', 'Source', 'ok')), id: 'c2', type: 'numeric', values: [1, 1] }],
    ref: readLink({ meta }).ref, descriptor, sourceTitle: 'Source', yesNo: ['Ja', 'Nein'], state,
  });
  const metas = (stack) => stack.filter((a) => a.method === 'setColumnMeta').map((a) => linkTotals({ meta: a.args[0].meta }));

  test('the metadata carries the positions; without or with damaged ones there are none', () => {
    assertDeepEqual(linkTotals({ meta: linkMeta({ ...REF, totals: [2] }, 'n', 'S', 'ok') }), [2]);
    assertDeepEqual(linkTotals({ meta: linkMeta(REF, 'n', 'S', 'ok') }), []);
    assertDeepEqual(linkTotals({ meta: null }), []);
    for (const totals of ['1', [-1], [null], { 0: 1 }]) assertDeepEqual(linkTotals({ meta: linkMeta({ ...REF, totals }, 'n', 'S', 'ok') }), []);
  });

  test('a link made before keeps its metadata byte by byte', () => {
    const meta = linkMeta(REF, 'name', 'Source', 'ok');
    assertEqual(meta.managedRef, 'table-link:{"id":"l1","source":"b1","table":"stats","params":{},"lang":"de","key":"name"}');
    assertDeepEqual(plan(meta, table([['A', 1]], [['Total', 1]])), []);
  });

  test('an update moves the positions with the table, in every column', () => {
    const meta = linkMeta({ ...REF, totals: [1] }, 'name', 'Source', 'ok');
    assertDeepEqual(plan(meta, table([['A', 1]], [['Total', 1]])), []);
    assertDeepEqual(metas(plan(meta, table([['A', 1], ['B', 2]], [['Total', 3]]))), [[2], [2]]);
    assertDeepEqual(metas(plan(meta, table([['A', 1], ['B', 2]]))), [[], []]);
    assertDeepEqual(metas(plan(meta, null)), [[], []]);
  });

  test('a source that is gone keeps values and positions', () => {
    const meta = linkMeta({ ...REF, totals: [1] }, 'name', 'Source', 'ok');
    assertDeepEqual(metas(plan(meta, null, 'missing')), [[1], [1]]);
  });

  test('a column the table gained carries the positions too', () => {
    const meta = linkMeta({ ...REF, totals: [1] }, 'name', 'Source', 'ok');
    const wider = { ...table([], []), columns: [...COLUMNS, { key: 'm', label: 'M', type: 'numeric' }], rows: [['Total', 1, 9], ['A', 1, 9]], totalRows: [0] };
    assertDeepEqual(metas(plan(meta, wider)), [[0], [0], [0]]);
  });
});

suite('total rows: chart from table', () => {
  test('a column with values in the total row only is not offered', () => {
    const d = { title: 'T', columns: [...COLUMNS, { key: 'sum', label: 'S', type: 'numeric' }], ...withTotals([['A', 1, null]], [['Total', 1, 5]]) };
    assertDeepEqual(chartChoices(d)[0].y.map((c) => c.key), ['n']);
    assertDeepEqual(chartChoices(table([], [['Total', 1]])), []);
  });
});

suite('total rows: reading columns', () => {
  const linked = (key, totals) => linkMeta({ ...REF, totals }, key, 'Source', 'ok');
  const SHEET = {
    name: { meta: linked('name', [1]), values: ['A', 'Total', 'B'] },
    n: { meta: linked('n', [1]), values: [1, 3, 2] },
    own: { meta: null, values: ['x', 'y', 'z'] },
  };
  const src = { read: (_, { columns: [id] }) => ({ columns: [{ id, name: id, ...SHEET[id] }] }), list: () => [] };
  const ref = (columnId) => ({ instanceId: 'w', sheetId: 's', columnId });

  test('sourceColumns reads every row as before', () => {
    const read = sourceColumns(src);
    for (const id of Object.keys(SHEET)) assertDeepEqual(read.values(ref(id)), SHEET[id].values);
    assertDeepEqual(read.totals(ref('n')), [1]);
    assertDeepEqual(read.totals(ref('own')), []);
    assertDeepEqual(read.totals(null), []);
  });

  test('the whole row is empty, also in columns that are not linked', () => {
    const read = withoutTotals(sourceColumns(src), [ref('own'), null, ref('n')]);
    assertDeepEqual(read.values(ref('n')), [1, null, 2]);
    assertDeepEqual(read.values(ref('own')), ['x', null, 'z']);
    assertEqual(read.name(ref('n')), 'n');
    assertDeepEqual(withoutTotals(sourceColumns(src), [ref('own')]).values(ref('own')), ['x', 'y', 'z']);
  });
});
