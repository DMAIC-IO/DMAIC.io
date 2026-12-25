/**
 * Link metadata and update plan. The planned stack runs against a real
 * worksheet model, so the tests check the sheet, not the stack's wording.
 */
import { suite, test, assertEqual, assertDeepEqual } from '../test-utils.js';
import { WorksheetModel } from '../../js/modules/worksheet/domain/model.js';
import { linkMeta, readLink } from '../../js/core/table-link/link-meta.js';
import { planLinkUpdate } from '../../js/core/table-link/link-plan.js';
import { seriesStatsTable } from '../../js/core/table-export/stats-descriptor.js';
import { computeSeriesStats } from '../../js/core/stats-panel.js';
import { formatGridNumber } from '../../js/core/datagrid/datagrid-utils.js';

const REF = { id: 'l1', source: 'pc1', table: 'stats', params: { group: 'a' }, lang: 'de' };
const SHEET = 's1';

const col = (key, type = 'numeric', label = key) => ({ key, type, label });
const table = (columns, rows) => ({ title: 'T', columns, rows });

/** A sheet whose linked columns hold `descriptor`, plus optional user columns. */
function sheetWith(descriptor, user = []) {
  const n = Math.max(descriptor.rows.length, ...user.map((u) => u.values.length));
  const pad = (a) => Array.from({ length: n }, (_, i) => a[i] ?? null);
  const columns = [
    ...descriptor.columns.map((c, i) => ({
      id: `c-${c.key}`, name: c.label, type: c.type, values: pad(descriptor.rows.map((r) => r[i])),
      meta: linkMeta(REF, c.key, 'Source', 'ok'),
    })),
    ...user.map((u) => ({ id: u.id, name: u.id, type: 'numeric', values: pad(u.values) })),
  ].map((c, i) => ({ unit: '', format: {}, shortName: `C${i + 1}`, ...c }));
  return WorksheetModel.fromJSON(
    { sheets: [{ id: SHEET, name: 'S', state: { columns, rowCount: n } }], activeSheetId: SHEET, sheetCounter: 1 },
  );
}

const read = (model) => {
  const sheet = model.sheetById(SHEET);
  return sheet.columns.map((c, i) => ({
    id: c.id, name: c.name, type: c.type, meta: c.meta ? JSON.parse(JSON.stringify(c.meta)) : null, values: [...sheet.data.columns[i]],
  }));
};

const plan = (model, descriptor, opts = {}) => planLinkUpdate({
  instanceId: 'ws1', sheetId: SHEET, columns: read(model), ref: REF, descriptor, sourceTitle: 'Source', yesNo: ['Ja', 'Nein'], state: 'ok', ...opts,
});

/** Run a stack on the model, references into earlier results included. */
function run(model, stack) {
  const results = {};
  for (const action of stack) {
    const args = JSON.parse(JSON.stringify(action.args[0]), (_, v) => (v?.$from
      ? v.path.split('.').slice(1).reduce((o, k) => o[k], results[v.$from]) : v));
    const out = model[action.method](args);
    if (action.id) results[action.id] = out;
  }
}

/** The first cell of every linked column as the grid shows it. */
const shownOf = (model) => Object.fromEntries(model.sheetById(SHEET).columns.map((c, i) => (
  [c.name, formatGridNumber(model.sheetById(SHEET).data.columns[i][0], c.format.decimals, 'en')])));

const valuesOf = (model) => Object.fromEntries(read(model).map((c) => [readLink(c)?.key ?? c.id, c.values]));

suite('table-link: metadata', () => {
  test('readLink returns what linkMeta wrote', () => {
    for (const state of ['ok', 'missing', 'loop']) {
      assertDeepEqual(readLink({ meta: linkMeta(REF, 'mean', 'Source', state) }), { ref: REF, key: 'mean', state });
    }
  });

  test('foreign and broken references are no links', () => {
    assertEqual(readLink({ meta: { managedRef: 'doe:1' } }), null);
    assertEqual(readLink({ meta: { managedRef: 'table-link:{oops' } }), null);
    assertEqual(readLink({ meta: { managedRef: 'table-link:null' } }), null);
    assertEqual(readLink({ meta: null }), null);
  });
});

suite('table-link: update plan', () => {
  const two = table([col('a'), col('b', 'text')], [[1, 'x'], [2, 'y']]);

  test('equal values plan nothing, empty rows at the end included', () => {
    const model = sheetWith(two, [{ id: 'u', values: [1, 2, 3, 4] }]);
    assertDeepEqual(plan(model, two), []);
  });

  test('more rows grow the sheet', () => {
    const model = sheetWith(two);
    run(model, plan(model, table(two.columns, [[1, 'x'], [2, 'y'], [3, 'z']])));
    assertDeepEqual(valuesOf(model), { a: [1, 2, 3], b: ['x', 'y', 'z'] });
  });

  test('fewer rows empty the surplus cells and keep the rows and user cells', () => {
    const model = sheetWith(two, [{ id: 'u', values: [7, 8] }]);
    run(model, plan(model, table(two.columns, [[1, 'x']])));
    assertDeepEqual(valuesOf(model), { a: [1, null], b: ['x', null], u: [7, 8] });
  });

  test('columns match by key after order and heading changed', () => {
    const model = sheetWith(two);
    run(model, plan(model, table([col('b', 'text', 'New B'), col('a', 'numeric', 'New A')], [['q', 9], ['r', 8]])));
    assertDeepEqual(valuesOf(model), { a: [9, 8], b: ['q', 'r'] });
    assertDeepEqual(read(model).map((c) => c.name), ['a', 'b']);
  });

  test('a new column is appended, linked, and named uniquely', () => {
    const model = sheetWith(two);
    run(model, plan(model, table([...two.columns, col('c', 'numeric', 'a')], [[1, 'x', 5], [2, 'y', 6]])));
    assertDeepEqual(valuesOf(model), { a: [1, 2], b: ['x', 'y'], c: [5, 6] });
    assertEqual(read(model)[2].name, 'a (2)');
    assertEqual(read(model)[2].meta.lock, 'hard');
  });

  test('a statistics table linked before it had SE, Q1 and Q3 keeps every column in place; the three are appended', () => {
    const now = seriesStatsTable(computeSeriesStats([{ name: 'A', values: [1, 2, 3, 4] }, { name: 'B', values: [5, 7, 9] }]), (k) => k);
    const added = ['seMean', 'q1', 'q3'];
    const keep = now.columns.map((c, i) => (added.includes(c.key) ? -1 : i)).filter((i) => i >= 0);
    const before = table(keep.map((i) => now.columns[i]), now.rows.map((r) => keep.map((i) => r[i])));
    assertEqual(before.columns.length, now.columns.length - 3);

    const model = sheetWith(before);
    const old = read(model);
    run(model, plan(model, now));
    const after = read(model);
    assertDeepEqual(after.slice(0, old.length), old);
    assertDeepEqual(after.slice(old.length).map((c) => readLink(c).key), added);
    assertDeepEqual(after.slice(old.length).map((c) => c.values[0]), added.map((k) => now.rows[0][now.columns.findIndex((c) => c.key === k)]));
    assertDeepEqual(plan(model, now), [], 'the second update changes nothing');
  });

  test('a new column of whole numbers shows them without decimals, any other keeps six', () => {
    const model = sheetWith(table([col('a')], [[1], [2]]));
    const more = [col('a'), col('whole'), col('mixed'), col('empty')];
    run(model, plan(model, table(more, [[1, 280, 280, null], [2, null, 0.5, null]])));
    assertDeepEqual(shownOf(model), { a: '1', whole: '280', mixed: '280.000000', empty: '' });
    assertDeepEqual(model.sheetById(SHEET).columns.map((c) => c.format.decimals ?? null), [null, null, 6, 6]);
    run(model, plan(model, table(more, [[1, 0.5, 3, 7], [2, 4, 4, 8]])));
    assertDeepEqual(shownOf(model), { a: '1', whole: '0.5', mixed: '3.000000', empty: '7.000000' }, 'an update keeps every format');
  });

  test('a column the source no longer delivers stays and becomes empty', () => {
    const model = sheetWith(two);
    run(model, plan(model, table([col('a')], [[1], [2]])));
    assertDeepEqual(valuesOf(model), { a: [1, 2], b: [null, null] });
  });

  test('two columns with the same label keep their own values', () => {
    const d = (x, y) => table([col('a', 'numeric', 'L'), col('b', 'numeric', 'L')], [[x, y]]);
    const model = sheetWith(d(1, 2));
    run(model, plan(model, d(3, 4)));
    assertDeepEqual(valuesOf(model), { a: [3], b: [4] });
  });

  test('a column that turns from text to numbers becomes numeric', () => {
    const model = sheetWith(table([col('a', 'text')], [[null]]));
    run(model, plan(model, table([col('a')], [[4]])));
    assertEqual(read(model)[0].type, 'numeric');
    assertDeepEqual(valuesOf(model), { a: [4] });
  });

  test('booleans become the words of the link language', () => {
    const model = sheetWith(table([col('a', 'text')], [['Nein']]));
    run(model, plan(model, table([col('a', 'text')], [[true]])));
    assertDeepEqual(valuesOf(model), { a: ['Ja'] });
  });

  test('no descriptor empties the linked cells', () => {
    const model = sheetWith(two, [{ id: 'u', values: [7, 8] }]);
    run(model, plan(model, null));
    assertDeepEqual(valuesOf(model), { a: [null, null], b: [null, null], u: [7, 8] });
  });

  test('missing and loop change only the metadata; ok brings it back', () => {
    const model = sheetWith(two);
    run(model, plan(model, null, { state: 'missing' }));
    assertDeepEqual(valuesOf(model), { a: [1, 2], b: ['x', 'y'] });
    assertDeepEqual(read(model).map((c) => readLink(c).state), ['missing', 'missing']);
    run(model, plan(model, two));
    assertDeepEqual(read(model).map((c) => readLink(c).state), ['ok', 'ok']);
  });

  test('columns of another link in the same sheet are left alone', () => {
    const model = sheetWith(two);
    const stack = plan(model, table(two.columns, [[5, 'n']]), { ref: { ...REF, id: 'l2' }, descriptor: null });
    assertDeepEqual(stack, []);
  });
});
