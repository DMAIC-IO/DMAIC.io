/** Benefit tracking: the lines with their totals as a table, the content as a tree. */
import { suite, test, assertDeepEqual, assertEqual } from '../../test-utils.js';
import { checkTableDescriptor } from '../../../js/core/table-export/descriptor.js';
import { State } from '../../../js/modules/benefit-tracking/domain/model.js';
import { benefitTable, toRows, toTree } from '../../../js/modules/benefit-tracking/io/export.js';
import { FULL, withLine } from './fixtures.js';

const t = (/** @type {string} */ key, /** @type {any} */ p) => (p?.n ? `${key} ${p.n}` : p?.currency ? `${key} ${p.currency}` : key);
/** @param {any} m @returns {any} */
const model = (m) => State.fromJSON(structuredClone(m));

suite('Benefit tracking — exports', () => {
  test('a row per line, then the totals per kind, numbers as numbers', () => {
    assertDeepEqual(toRows(model(FULL), t), [
      ['benefit', 'kind', 'unit', 'exportUnitValue EUR', 'plannedQuantity', 'realizedQuantity', 'exportPlanned EUR', 'exportRealized EUR', 'share', 'confirmedBy'],
      ['Less scrap', 'kind_hard', 'pcs', 2.5, 4000, 3200, 10000, 8000, 0.8, 'Controlling'],
      ['Less rework', 'kind_hard', 'h', 45, 300, 340, 13500, 15300, 340 / 300, ''],
      ['Fewer calls', 'kind_soft', 'calls', null, 1200, 900, null, null, 0.75, ''],
      ['totalHard', null, null, null, null, null, 23500, 23300, 23300 / 23500, null],
      ['totalSoft', null, null, null, null, null, null, null, null, null],
    ]);
  });

  test('the descriptor is valid; a kind without lines has no total', () => {
    const m = model({ ...FULL, benefits: FULL.benefits.slice(0, 1) });
    const table = benefitTable(m, t);
    checkTableDescriptor(table);
    assertDeepEqual(table?.rows.map((r) => r[0]), ['Less scrap', 'totalHard']);
  });

  test('without lines there is no table; an unnamed line gets its placeholder', () => {
    assertEqual(benefitTable(model({ currency: 'EUR', benefits: [] }), t), null);
    assertEqual(toRows(model({ currency: 'EUR', benefits: [] }), t), null);
    assertEqual(toRows(model(withLine('rework', { name: ' ' })), t)?.[2][0], 'unnamedBenefit 2');
  });

  test('the tree holds content and summary', () => {
    const tree = /** @type {any} */ (toTree(model(FULL)));
    assertDeepEqual(Object.keys(tree), ['currency', 'benefits', 'summary']);
    assertDeepEqual(tree.benefits, FULL.benefits);
    assertEqual(tree.summary.hard.planned, 23500);
  });
});
