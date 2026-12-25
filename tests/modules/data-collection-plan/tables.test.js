/** Data collection plan: the linkable check sheet (domain/tables.js) — keys of the columns and names of the rows. */
import { suite, test, assertDeepEqual, assertEqual, assertTrue } from '../../test-utils.js';
import tables from '../../../js/modules/data-collection-plan/domain/tables.js';
import { State } from '../../../js/modules/data-collection-plan/domain/model.js';
import { derivedReader } from '../../../js/core/derived.js';
import { checkLinkable } from '../../helpers/row-names.js';
import { sheetSource } from '../../helpers/sheet-source.js';
import { S } from './fixtures.js';

const t = (/** @type {string} */ key, /** @type {any} */ p) => (p ? `${key} ${p.n}` : key);
const SRC = sheetSource({});
/** @param {object} [over] fields of the state */
function build(over = {}) {
  const model = State.fromJSON({ ...structuredClone(S), ...over });
  const table = tables.checksheet({ model, d: derivedReader(model, SRC, t), src: SRC, t, params: {} });
  return table && checkLinkable('data-collection-plan', 'checksheet', table);
}
const keys = (/** @type {any} */ table) => table.columns.map((/** @type {any} */ c) => c.key);

suite('Data collection plan — linkable check sheet', () => {
  test('a row per category, a column per column of the sheet, with totals', () => {
    const table = build();
    assertEqual(table?.title, 'Complaints');
    assertDeepEqual(keys(table), ['category', 'column:early:Early shift', 'column:night:Night shift', 'total']);
    assertDeepEqual(table?.rows, [['Late', 3, 4, 7], ['Cold', 0, 2, 2], ['total', 3, 6, 9]]);
  });

  test('a renamed column is another one, so no count stands below an old heading', () => {
    assertDeepEqual(keys(build({ columns: [{ id: 'early', name: 'Morning' }, S.columns[1]] })), ['category', 'column:early:Morning', 'column:night:Night shift', 'total']);
  });

  test('columns without a name or with the same one stay apart', () => {
    const table = build({ columns: [{ id: 'early', name: '' }, { id: 'night', name: '' }] });
    assertDeepEqual(keys(table), ['category', 'column:early:1', 'column:night:2', 'total']);
    assertDeepEqual(table?.columns.map((c) => c.label), ['category', 'unnamedColumn 1', 'unnamedColumn 2', 'total']);
    assertTrue(!!build({ columns: [{ id: 'early', name: 'A' }, { id: 'night', name: 'A' }] }));
  });

  test('a category without a name stays empty; without categories there is no table', () => {
    assertDeepEqual(build({ categories: [S.categories[0], { id: 'cold', name: ' ' }] })?.rows.map((r) => r[0]), ['Late', null, 'total']);
    assertEqual(build({ categories: [], counts: {} }), null);
  });
});
