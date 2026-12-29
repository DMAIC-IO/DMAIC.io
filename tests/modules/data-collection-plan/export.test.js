/** Data collection plan: both tables and the tree. */
import { suite, test, assertEqual, assertDeepEqual } from '../../test-utils.js';
import { checkSheetTable } from '../../../js/modules/data-collection-plan/domain/tables.js';
import { planTable, toRows, toTree } from '../../../js/modules/data-collection-plan/io/export.js';
import { S } from './fixtures.js';

const t = (/** @type {string} */ key, /** @type {any} */ p) => (p ? `${key} ${p.n}` : key);
const m = /** @type {any} */ (S);

suite('Data collection plan — export', () => {
  test('the plan with translated choices; an open data type is empty', () => {
    const table = planTable({ items: [S.items[0], { ...S.items[0], id: 'i2', dataType: '', msaStatus: 'exempt' }] }, t);
    assertDeepEqual(table?.columns.map((c) => c.label), ['metric', 'definition', 'dataType', 'source', 'sample', 'owner', 'period', 'msaStatus']);
    assertDeepEqual(table?.rows[0], ['Delivery time', 'Order to doorbell', 'dataType_continuous', 'Till', '5 per shift', 'Kim', 'Week 2', 'msa_open']);
    assertDeepEqual([table?.rows[1][2], table?.rows[1][7]], [null, 'msa_exempt']);
  });

  test('the check sheet with totals, unnamed ones with their placeholder', () => {
    const table = checkSheetTable({ ...m, columns: [S.columns[0], { id: 'night', name: '' }] }, t);
    assertEqual(table?.title, 'Complaints');
    assertDeepEqual(table?.columns.map((c) => c.label), ['category', 'Early shift', 'unnamedColumn 2', 'total']);
    assertDeepEqual(table?.rows, [['Late', 3, 4, 7], ['Cold', 0, 2, 2], ['total', 3, 6, 9]]);
  });

  test('empty parts give no table', () => {
    assertEqual(planTable({ items: [] }, t), null);
    assertEqual(checkSheetTable({ ...m, categories: [] }, t), null);
  });

  test('the file export follows the visible tab', () => {
    assertEqual(toRows(m, t)?.[0][0], 'category');
    assertEqual(toRows({ ...m, tab: 'plan' }, t)?.[0][0], 'metric');
  });

  test('the tree holds content and totals', () => {
    const { tab: _tab, ...content } = structuredClone(S);
    assertDeepEqual(toTree(m), { ...content, totals: { rows: { late: 7, cold: 2 }, columns: { early: 3, night: 6 }, grand: 9 } });
  });
});
