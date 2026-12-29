/** Benefit tracking: the lines with their totals as a table, the content as a tree. */
import { suite, test, assertDeepEqual, assertEqual } from '../../test-utils.js';
import { checkTableDescriptor } from '../../../js/core/table-export/descriptor.js';
import { State } from '../../../js/modules/benefit-tracking/domain/model.js';
import { computeCautious } from '../../../js/modules/benefit-tracking/domain/cautious.js';
import { benefitTable, bookingTable, cautiousTable, costTable } from '../../../js/modules/benefit-tracking/domain/tables.js';
import { toRows, toSheets, toTree } from '../../../js/modules/benefit-tracking/io/export.js';
import { COSTS, FULL, GOAL, bookings, charterSource, withCost, withLine } from './fixtures.js';

const t = (/** @type {string} */ key, /** @type {any} */ p) => (p?.n ? `${key} ${p.n}` : p?.currency ? `${key} ${p.currency}` : key);
/** @param {any} m @returns {any} */
const model = (m) => State.fromJSON(structuredClone(m));
/** The cautious values with one charter `pc`. @param {any} m */
const cautious = (m) => computeCautious(m.benefits, charterSource({ pc: [GOAL] }));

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

  test('the costs are a table of their own with sums and payback', () => {
    const table = costTable(model({ ...FULL, costs: withCost('scale', { name: '', actual: null }) }), t);
    checkTableDescriptor(table);
    assertDeepEqual(table?.columns.map((c) => c.label), ['cost', 'recurrence', 'exportPlanned EUR', 'exportActual EUR']);
    assertDeepEqual(table?.rows, [
      ['unnamedCost 1', 'recurrence_once', 10000, null],
      ['Training', 'recurrence_once', 1750, 1780],
      ['Maintenance', 'recurrence_yearly', 2000, 2000],
      ['totalOnce', null, 11750, 1780],
      ['totalYearly', null, 2000, 2000],
      ['payback', null, 11750 / 21500 * 12, null],
    ]);
  });

  test('one sheet per table that has lines', () => {
    const names = (/** @type {any} */ m) => { const s = toSheets(model(m), cautious(model(m)), t); return s && Object.keys(s); };
    assertDeepEqual(names({ ...FULL, costs: COSTS }), ['tableTitle', 'costs']);
    assertDeepEqual(names(FULL), ['tableTitle']);
    assertDeepEqual(names({ ...FULL, benefits: [], costs: COSTS }), ['costs']);
    assertEqual(names({ currency: 'EUR', benefits: [], costs: [] }), null);
  });

  test('booked months are a sheet in calendar order; the benefit table shows the quantity in use', () => {
    const m = model(withLine('scrap', { bookings: bookings([2026, 2, null], [2026, 1, 300]) }));
    const table = bookingTable(m, t);
    checkTableDescriptor(table);
    assertDeepEqual(table?.rows, [['Less scrap', '2026-01', 'pcs', 300, 750], ['Less scrap', '2026-02', 'pcs', null, null]]);
    assertEqual(bookingTable(m, t, 'rework'), null);
    assertEqual(bookingTable(model(FULL), t), null);
    assertDeepEqual(Object.keys(toSheets(m, cautious(m), t) ?? {}), ['tableTitle', 'bookings']);
    assertDeepEqual(benefitTable(m, t)?.rows[0].slice(5, 8), [3600, 10000, 9000]);
  });

  test('cautious values are a table of the linked lines with a total per linked kind', () => {
    const m = model(withLine('scrap', { goal: { instanceId: 'pc', goalId: 'g1' } }));
    const table = cautiousTable(m, cautious(m), t);
    checkTableDescriptor(table);
    // The second hard line has a money value but no goal: the total stays open.
    assertDeepEqual(table?.rows, [
      ['Less scrap', 38, 33, 36, 0.4, 1280, 3200],
      ['totalHard', null, null, null, null, null, null],
    ]);
    assertDeepEqual(Object.keys(toSheets(m, cautious(m), t) ?? {}), ['tableTitle', 'cautious']);
    assertEqual(cautiousTable(model(FULL), cautious(model(FULL)), t), null);
  });

  test('the tree holds content and results', () => {
    const tree = /** @type {any} */ (toTree(model(FULL), cautious(model(FULL))));
    assertDeepEqual(Object.keys(tree), ['currency', 'benefits', 'costs', 'summary', 'payback', 'monthly', 'cautious']);
    assertDeepEqual(tree.benefits, FULL.benefits);
    assertEqual(tree.summary.hard.planned, 23500);
  });
});
