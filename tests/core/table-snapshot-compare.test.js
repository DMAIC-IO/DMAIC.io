/**
 * Comparing two states of a table (core/table-snapshot/compare.js): rows by
 * name, columns by key, never by position.
 */
import { suite, test, assertEqual, assertDeepEqual } from '../test-utils.js';
import { changeTexts, compareTables, numberText } from '../../js/core/table-snapshot/compare.js';

const col = (key, type = 'numeric', label = key.toUpperCase()) => ({ key, label, type });
const COLUMNS = [col('index', 'text'), col('value')];
const table = (rows, columns = COLUMNS, rowId = ['index']) => ({ title: 'T', columns, rows, rowId });

/** Compact form: per row its state and per cell `before>after` where changed. */
const brief = (out) => out.rows.map((r) => [r.state, ...r.cells.map((c) => (c.changed ? `${c.before}>${c.after}` : (r.state === 'removed' ? c.before : c.after)))]);

suite('table-snapshot compare', () => {
  test('rows are matched by name when their order changes', () => {
    const out = compareTables(table([['Cp', 1.33], ['Cpk', 1.1]]), table([['Cpk', 1.4], ['Cp', 1.33]]));
    assertDeepEqual(brief(out), [['same', 'Cpk', '1.1>1.4'], ['same', 'Cp', 1.33]]);
    assertDeepEqual(out.counts, { values: 1, rowsAdded: 0, rowsRemoved: 0, columnsAdded: 0, columnsRemoved: 0 });
  });

  test('new rows stay in place, gone rows follow at the end', () => {
    const out = compareTables(table([['A', 1], ['B', 2]]), table([['C', 3], ['B', 2]]));
    assertDeepEqual(brief(out), [['added', 'C', 3], ['same', 'B', 2], ['removed', 'A', 1]]);
    assertEqual(out.counts.values, 0);
    assertEqual(out.counts.rowsAdded, 1);
    assertEqual(out.counts.rowsRemoved, 1);
  });

  test('columns are matched by key; new, gone and renamed ones are marked', () => {
    const before = table([['A', 1, 5]], [col('index', 'text'), col('gone'), col('value', 'numeric', 'Old name')]);
    const after = table([['A', 5, 9]], [col('index', 'text'), col('value', 'numeric', 'New name'), col('fresh')]);
    const out = compareTables(before, after);
    assertDeepEqual(out.columns.map((c) => [c.key, c.state, c.was]), [
      ['index', 'same', null], ['value', 'same', 'Old name'], ['fresh', 'added', null], ['gone', 'removed', null],
    ]);
    assertEqual(out.counts.values, 0, 'cells of a new or gone column are no changed values');
    assertDeepEqual(out.rows[0].cells.map((c) => [c.before, c.after]), [['A', 'A'], [5, 5], [null, 9], [1, null]]);
  });

  test('rows that share a name in either state are left out and named', () => {
    const out = compareTables(table([['A', 1], ['A', 2], ['B', 3]]), table([['A', 1], ['B', 4]]));
    assertDeepEqual(brief(out), [['same', 'B', '3>4']]);
    assertDeepEqual(out.ambiguous, [['A']]);
    const now = compareTables(table([['A', 1]]), table([['A', 1], ['A', 2]]));
    assertDeepEqual(now.rows, []);
    assertDeepEqual(now.ambiguous, [['A']]);
  });

  test('a row without a name is never matched: it may be another one now', () => {
    const out = compareTables(table([[null, 1], ['B', 9]]), table([['A', 1], [null, 9]]));
    assertDeepEqual(brief(out), [['added', 'A', 1], ['removed', 'B', 9]]);
    assertDeepEqual(out.ambiguous, [[null]]);
    assertEqual(out.counts.values, 0);
    // In one state only it is neither new nor gone; an empty text is no name either.
    for (const empty of [null, '']) {
      for (const [a, b] of [[[[empty, 1]], []], [[], [[empty, 1]]]]) {
        const one = compareTables(table(a), table(b));
        assertDeepEqual([one.rows, one.ambiguous], [[], [[empty]]]);
      }
    }
  });

  test('a name of several cells counts as soon as one of them is filled', () => {
    const columns = [col('step', 'text'), col('cause', 'text'), col('value')];
    const named = (rows) => table(rows, columns, ['step', 'cause']);
    const out = compareTables(named([['A', null, 1], [null, 'x', 2], [null, null, 3]]), named([['A', null, 5], [null, 'x', 2], [null, null, 4]]));
    assertDeepEqual(brief(out), [['same', 'A', null, '1>5'], ['same', null, 'x', 2]]);
    assertDeepEqual(out.ambiguous, [[null, null]]);
  });

  test('a table that always has one row needs no name', () => {
    const out = compareTables(table([[1]], [col('n')], []), table([[2]], [col('n')], []));
    assertDeepEqual(brief(out), [['same', '1>2']]);
  });

  test('other naming columns: no comparison', () => {
    const grouped = table([['A', 'x', 1]], [col('index', 'text'), col('group', 'text'), col('value')], ['index', 'group']);
    assertEqual(compareTables(table([['A', 1]]), grouped), null);
    assertEqual(compareTables(grouped, table([['A', 1]])), null);
  });

  test('names compare by type: 1 is not "1"', () => {
    const out = compareTables(table([[1, 5]]), table([['1', 5]]));
    assertDeepEqual(out.rows.map((r) => r.state), ['added', 'removed']);
  });

  test('rounding noise is no change, an empty cell is one', () => {
    const noise = compareTables(table([['A', 0.1 + 0.2]]), table([['A', 0.3]]));
    assertEqual(noise.counts.values, 0);
    const filled = compareTables(table([['A', null], ['B', 0]]), table([['A', 0], ['B', null]]));
    assertEqual(filled.counts.values, 2);
  });

  test('numbers: four significant digits, more where both would look alike', () => {
    assertEqual(numberText(1.23456, 'de'), '1,235');
    assertEqual(numberText(12345.6, 'en'), '12,346');
    assertDeepEqual(changeTexts(1.33, 1.52, 'de'), { before: '1,33', after: '1,52', diff: '+0,19' });
    assertDeepEqual(changeTexts(1234.5, 1234.6, 'en'), { before: '1,234.5', after: '1,234.6', diff: '+0.1' });
    assertDeepEqual(changeTexts(2, -1, 'en'), { before: '2', after: '-1', diff: '-3' });
    assertDeepEqual(changeTexts(1, 1 + 1e-7, 'de'), { before: '1', after: '1,0000001', diff: '+1e-7' });
    assertDeepEqual(changeTexts(1e-9, 3e-9, 'en').diff, '+2e-9');
  });
});
