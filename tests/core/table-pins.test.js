/**
 * Pinned tables (core/table-pin/pins.js): what identifies a row, which values
 * can be pinned, and finding a pinned value again without ever taking another one.
 */
import { suite, test, assertEqual, assertDeepEqual, assertThrows, assertTrue } from '../test-utils.js';
import { checkTableDescriptor } from '../../js/core/table-export/descriptor.js';
import { createPin, findValue, rowKeys, samePin, valueChoices } from '../../js/core/table-pin/pins.js';
import { seriesStatsTable } from '../../js/core/table-export/stats-descriptor.js';
import { computeSeriesStats } from '../../js/core/stats-panel.js';

const col = (key, type = 'numeric', label = key.toUpperCase()) => ({ key, label, type });
const table = (columns, rows, extra = {}) => checkTableDescriptor({ title: 'T', columns, rows, ...extra });

const INDICES = (rows = [['Cp', 1.5, 1.2], ['Cpk', 1.3, null]]) => table([col('index', 'text'), col('value'), col('lower')], rows);
const CPK = { column: 'value', label: 'VALUE', row: { index: 'Cpk' } };

suite('table pins: rowId of a descriptor', () => {
  test('is kept by the check', () => {
    assertDeepEqual(table([col('a'), col('b')], [[1, 2]], { rowId: ['b'] }).rowId, ['b']);
    assertDeepEqual(table([col('a')], [[1]], { rowId: [] }).rowId, []);
    assertEqual('rowId' in table([col('a')], [[1]]), false);
  });

  test('must name columns of the table', () => {
    assertThrows(() => table([col('a')], [[1]], { rowId: ['x'] }));
    assertThrows(() => table([col('a')], [[1]], { rowId: 'a' }));
  });
});

suite('table pins: what identifies a row', () => {
  test('the text columns at the left edge', () => {
    assertDeepEqual(rowKeys(table([col('c', 'text'), col('g', 'text'), col('n'), col('note', 'text')], [])), ['c', 'g']);
  });
  test('the first column when it holds numbers', () => {
    assertDeepEqual(rowKeys(table([col('point'), col('value'), col('m', 'text')], [])), ['point']);
  });
  test('what the table declares wins', () => {
    assertDeepEqual(rowKeys(table([col('rank'), col('dist', 'text')], [], { rowId: ['dist'] })), ['dist']);
    assertDeepEqual(rowKeys(table([col('n'), col('mean')], [], { rowId: [] })), []);
  });
});

suite('table pins: values to choose from', () => {
  test('unique rows and numeric columns that do not name the row', () => {
    const { rows, columns } = valueChoices(INDICES());
    assertDeepEqual(rows, [{ index: 'Cp' }, { index: 'Cpk' }]);
    assertDeepEqual(columns.map((c) => c.key), ['value', 'lower']);
  });

  test('rows with the same name are not offered, neither are unnamed ones', () => {
    const d = INDICES([['A', 1, 1], ['A', 2, 2], ['B', 3, 3], [null, 4, 4]]);
    assertDeepEqual(valueChoices(d).rows, [{ index: 'B' }]);
  });

  test('null when there is nothing to choose', () => {
    assertEqual(valueChoices(INDICES([['A', 1, 1], ['A', 2, 2]])), null, 'no unique row');
    assertEqual(valueChoices(table([col('a', 'text'), col('b', 'text')], [['x', 'y']])), null, 'no numbers');
    assertEqual(valueChoices(table([col('a', 'text'), col('b')], [['x', null]])), null, 'only empty numbers');
  });

  test('a table of one row has a row without a name', () => {
    assertDeepEqual(valueChoices(table([col('n'), col('mean')], [[3, 2]], { rowId: [] })).rows, [{}]);
  });
});

suite('table pins: find the value again', () => {
  test('follows the row when others come, go or move', () => {
    assertDeepEqual(findValue(INDICES(), CPK), { row: 1, column: 1 });
    assertDeepEqual(findValue(INDICES([['Cpk', 9, 9], ['Pp', 1, 1], ['Cp', 2, 2]]), CPK), { row: 0, column: 1 });
  });

  test('a missing value is still found', () => {
    assertDeepEqual(findValue(INDICES([['Cpk', null, null]]), CPK), { row: 0, column: 1 });
  });

  test('a renamed or removed row shows no other value', () => {
    assertDeepEqual(findValue(INDICES([['Cp', 1, 1], ['Cpk*', 2, 2]]), CPK), { problem: 'row' });
  });

  test('a row that is no longer unique shows no value', () => {
    assertDeepEqual(findValue(INDICES([['Cpk', 1, 1], ['Cpk', 2, 2]]), CPK), { problem: 'ambiguous' });
  });

  test('a removed column or one with another heading shows no value', () => {
    const gone = table([col('index', 'text'), col('lower')], [['Cpk', 1]]);
    assertDeepEqual(findValue(gone, CPK), { problem: 'column' });
    const renamed = table([col('index', 'text'), col('value', 'numeric', 'Other')], [['Cpk', 1]]);
    assertDeepEqual(findValue(renamed, CPK), { problem: 'column' });
  });

  test('a table that names its rows by other columns now shows no value', () => {
    const grouped = table([col('index', 'text'), col('group', 'text'), col('value')], [['Cpk', 'A', 1]]);
    assertDeepEqual(findValue(grouped, CPK), { problem: 'row' });
  });

  test('a table of one row that has several now shows no value', () => {
    const pin = { column: 'n', label: 'N', row: {} };
    const one = (rows) => table([col('n')], rows, { rowId: [] });
    assertDeepEqual(findValue(one([[3]]), pin), { row: 0, column: 0 });
    assertDeepEqual(findValue(one([[3], [4]]), pin), { problem: 'ambiguous' });
  });
});

suite('table pins: the stored form', () => {
  const link = { table: 'indices', params: { a: 1 }, suffix: 'X' };

  test('whole table and single value', () => {
    const base = { source: 'i1', link, lang: 'de', title: 'Welle', descriptor: INDICES() };
    assertDeepEqual(createPin(base), { source: 'i1', table: 'indices', params: { a: 1 }, suffix: 'X', lang: 'de', title: 'Welle', value: null });
    assertDeepEqual(createPin({ ...base, choice: { row: { index: 'Cpk' }, column: 'value' } }).value, CPK);
    assertEqual(createPin({ ...base, choice: { row: { index: 'Cq' }, column: 'value' } }), null, 'the row is gone');
    assertEqual(createPin({ ...base, choice: { row: { index: 'Cpk' }, column: 'x' } }), null, 'the column is gone');
  });

  test('without suffix there is none', () => {
    const pin = createPin({ source: 'i', link: { table: 't', params: {} }, lang: 'de', title: '', descriptor: INDICES() });
    assertEqual('suffix' in pin, false);
  });

  test('the same content is recognised, whatever title or order of keys', () => {
    const a = { source: 'i', table: 't', params: { x: 1, y: 2 }, lang: 'de', title: 'A', value: CPK };
    assertEqual(samePin(a, { ...a, title: 'B', params: { y: 2, x: 1 } }), true);
    assertEqual(samePin(a, { ...a, value: null }), false);
    assertEqual(samePin(a, { ...a, value: { ...CPK, row: { index: 'Cp' } } }), false);
    assertEqual(samePin(a, { ...a, source: 'j' }), false);
  });
});

suite('table pins: statistics table', () => {
  test('a value pinned before the table had SE, Q1 and Q3 still points at the same cell', () => {
    const now = seriesStatsTable(computeSeriesStats([{ name: 'A', values: [1, 2, 3, 4] }, { name: 'B', values: [5, 7, 9] }]), (k) => k);
    const added = ['seMean', 'q1', 'q3'];
    const keep = now.columns.map((c, i) => (added.includes(c.key) ? -1 : i)).filter((i) => i >= 0);
    const before = { ...now, columns: keep.map((i) => now.columns[i]), rows: now.rows.map((r) => keep.map((i) => r[i])) };
    for (const { key, type } of before.columns) {
      if (type === 'text') continue;
      const pin = createPin({ source: 's', link: { table: 'stats', params: {} }, lang: 'de', title: 'T', descriptor: before, choice: { row: { series: 'B' }, column: key } });
      const was = findValue(before, pin.value);
      const is = findValue(now, pin.value);
      assertEqual(now.columns[is.column].key, key);
      assertEqual(now.rows[is.row][is.column], before.rows[was.row][was.column], key);
    }
    for (const key of added) assertTrue(valueChoices(now).columns.some((c) => c.key === key), key);
  });
});
