/**
 * The comparison as a table for the menu (core/table-snapshot/compare-export.js).
 */
import { suite, test, assertEqual, assertDeepEqual, assertClose } from '../test-utils.js';
import { comparisonTable } from '../../js/core/table-snapshot/compare-export.js';
import { checkTableDescriptor } from '../../js/core/table-export/descriptor.js';

const t = (key, p) => (p ? `${p.name} (${key.split('.')[1]})` : key);
const INDEX = { key: 'index', label: 'Index', type: 'text' };
const num = (key, label = key) => ({ key, label, type: 'numeric' });
const table = (columns, rows) => ({ title: 'x', columns, rows, rowId: ['index'] });
const run = (before, after) => {
  const out = comparisonTable({ snapshot: /** @type {any} */ (before), now: after, title: 'Indices: comparison', t });
  if (out) checkTableDescriptor(out);
  return out && { labels: out.columns.map((c) => c.label), rows: out.rows, title: out.title, types: out.columns.map((c) => c.type) };
};

suite('table-snapshot export', () => {
  test('earlier value and difference stand behind a column that changed, raw', () => {
    const out = run(table([INDEX, num('value'), num('low')], [['Cp', 1.333333, 1], ['Pp', 1.2, 1]]), table([INDEX, num('value'), num('low')], [['Cp', 1.52, 1], ['Pp', 1.2, 1]]));
    assertEqual(out.title, 'Indices: comparison');
    assertDeepEqual(out.labels, ['Index', 'value', 'value (before)', 'value (diff)', 'low', 'export.change']);
    assertDeepEqual(out.types, ['text', 'numeric', 'numeric', 'numeric', 'numeric', 'text']);
    assertClose(out.rows[0][3], 0.186667, 1e-9);
    assertDeepEqual(out.rows[0].slice(0, 3), ['Cp', 1.52, 1.333333]);
    assertDeepEqual(out.rows[1], ['Pp', 1.2, 1.2, null, 1, null]);
  });

  test('a row that is gone has only earlier values, a new one only today', () => {
    const out = run(table([INDEX, num('value')], [['Pp', 1.2]]), table([INDEX, num('value')], [['Ppk', 1.4]]));
    assertDeepEqual(out.labels, ['Index', 'value', 'value (before)', 'export.change']);
    assertDeepEqual(out.rows, [['Ppk', 1.4, null, 'state.added'], ['Pp', null, 1.2, 'state.removed']]);
  });

  test('new, gone and renamed columns', () => {
    const out = run(table([INDEX, num('a', 'old'), num('b')], [['Cp', 1, 2]]), table([INDEX, num('a', 'new'), num('c')], [['Cp', 3, 4]]));
    assertDeepEqual(out.labels, ['Index', 'new', 'old (before)', 'new (diff)', 'c', 'b (before)', 'export.change']);
    assertDeepEqual(out.rows, [['Cp', 3, 1, 2, 4, 2, 'state.changed']]);
  });

  test('a changed text has no difference; nothing changed adds nothing', () => {
    const text = { key: 'v', label: 'v', type: 'text' };
    assertDeepEqual(run(table([INDEX, text], [['a', 'x']]), table([INDEX, text], [['a', 'y']])).labels, ['Index', 'v', 'v (before)', 'export.change']);
    assertDeepEqual(run(table([INDEX, num('v')], [['a', 1]]), table([INDEX, num('v')], [['a', 1]])).labels, ['Index', 'v', 'export.change']);
  });

  test('null when nothing can be compared', () => {
    assertEqual(run({ ...table([INDEX, num('v')], [['a', 1]]), rowId: ['v'] }, table([INDEX, num('v')], [['a', 1]])), null);
    assertEqual(run(table([INDEX, num('v')], [['a', 1], ['a', 2]]), table([INDEX, num('v')], [['a', 1]])), null);
  });
});
