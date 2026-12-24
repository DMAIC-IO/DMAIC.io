/**
 * Kano: the linkable table (domain/tables.js) — keys, raw values, no table
 * without a result.
 */
import { suite, test, assertDeepEqual, assertEqual } from '../../test-utils.js';
import tables from '../../../js/modules/kano/domain/tables.js';
import { State } from '../../../js/modules/kano/domain/model.js';
import { checkTableDescriptor } from '../../../js/core/table-export/descriptor.js';
import { derivedReader } from '../../../js/core/derived.js';
import { sheetSource } from '../../helpers/sheet-source.js';

const SRC = sheetSource({});

const t = (key) => key;
/** @param {any} model @param {any} [src] */
const build = (model, src = SRC) => {
  const table = tables.result({ model, d: derivedReader(model, src, t), src, t, params: {} });
  return table && checkTableDescriptor(table);
};
const keys = (table) => table.columns.map((c) => c.key);
const model = (over = {}) => State.fromJSON({
  ...new State().toJSON(),
  items: [{ id: 'i1', nodeId: null, label: 'Fast', path: '', missing: false }, { id: 'i2', nodeId: null, label: 'Cheap', path: '', missing: false }],
  respondents: [{ id: 'r1', name: 'Ada' }],
  answers: { r1: { i1: { f: 1, d: 5, w: 9 } } },
  options: { importance: true },
  ...over,
});

suite('kano linkable tables', () => {
  test('counts, category and coefficients per item', () => {
    const table = build(model());
    assertDeepEqual(keys(table), ['item', 'M', 'O', 'A', 'I', 'R', 'Q', 'category', 'cs', 'ds', 'importanceMean']);
    assertDeepEqual(table.rows.find((r) => r[0] === 'Fast'), ['Fast', 0, 1, 0, 0, 0, 0, 'catO', 1, -1, 9]);
    assertDeepEqual(table.rows.find((r) => r[0] === 'Cheap'), ['Cheap', 0, 0, 0, 0, 0, 0, null, null, null, null]);
  });

  test('no importance column while it is off, no table without items', () => {
    assertEqual(keys(build(model({ options: { importance: false } }))).includes('importanceMean'), false);
    assertEqual(build(model({ items: [], answers: {} })), null);
  });
});
