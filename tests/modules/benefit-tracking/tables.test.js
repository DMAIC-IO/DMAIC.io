/** Benefit tracking: the linkable tables (domain/tables.js) — keys, row names and what empties a link. */
import { suite, test, assertDeepEqual, assertEqual, assertTrue } from '../../test-utils.js';
import tables, { selections } from '../../../js/modules/benefit-tracking/domain/tables.js';
import { State } from '../../../js/modules/benefit-tracking/domain/model.js';
import { derivedReader } from '../../../js/core/derived.js';
import { valueChoices } from '../../../js/core/table-pin/pins.js';
import { compareTables } from '../../../js/core/table-snapshot/compare.js';
import { checkLinkable } from '../../helpers/row-names.js';
import { COSTS, FULL, GOAL, bookings, charterSource, withCost, withLine } from './fixtures.js';

const t = (/** @type {string} */ key, /** @type {any} */ p) => (p?.n ? `${key} ${p.n}` : p?.currency ? `${key} ${p.currency}` : key);
/**
 * @param {'benefits'|'bookings'|'cautious'|'costs'} name @param {any} state
 * @param {{ params?: any, src?: any }} [over]
 */
function build(name, state, { params = {}, src = charterSource({ pc: [GOAL] }) } = {}) {
  const model = State.fromJSON(structuredClone(state));
  const table = tables[name](/** @type {any} */ ({ model, d: derivedReader(model, src, t), src, t, params }));
  return table && checkLinkable('benefit-tracking', name, table);
}
const keys = (/** @type {any} */ table) => table.columns.map((/** @type {any} */ c) => c.key);
const names = (/** @type {any} */ table) => table.rows.map((/** @type {any} */ r) => r[0]);
const LINKED = withLine('scrap', { goal: { instanceId: 'pc', goalId: 'g1' } });
const BOOKED = withLine('scrap', { bookings: bookings([2026, 2, null], [2026, 1, 300]) });

suite('Benefit tracking — linkable tables', () => {
  test('benefits with their totals; an empty text is an empty cell', () => {
    const table = build('benefits', FULL);
    assertDeepEqual(keys(table), ['benefit', 'kind', 'unit', 'unitValue:EUR', 'plannedQuantity', 'realizedQuantity', 'planned:EUR', 'realized:EUR', 'share', 'confirmedBy']);
    assertDeepEqual(table?.rows.slice(1), [
      ['Less rework', 'kind_hard', 'h', 45, 300, 340, 13500, 15300, 340 / 300, null],
      ['Fewer calls', 'kind_soft', 'calls', null, 1200, 900, null, null, 0.75, null],
      ['totalHard', null, null, null, null, null, 23500, 23300, 23300 / 23500, null],
      ['totalSoft', null, null, null, null, null, null, null, null, null],
    ]);
  });

  test('another currency is another column: amounts never land below the old heading', () => {
    const amounts = (/** @type {any} */ state, /** @type {any} */ name) => keys(build(name, state)).filter((/** @type {string} */ k) => k.includes(':'));
    const usd = { ...LINKED, costs: COSTS, currency: 'USD' };
    assertDeepEqual(amounts(usd, 'benefits'), ['unitValue:USD', 'planned:USD', 'realized:USD']);
    assertDeepEqual(amounts(usd, 'costs'), ['planned:USD', 'actual:USD']);
    assertDeepEqual(amounts(usd, 'cautious'), ['amount:USD']);
  });

  test('a line without a name stays empty and is not offered as a single value', () => {
    const table = build('benefits', withLine('rework', { name: ' ' }));
    assertDeepEqual(names(table), ['Less scrap', null, 'Fewer calls', 'totalHard', 'totalSoft']);
    assertDeepEqual(valueChoices(/** @type {any} */ (table))?.rows.map((r) => r.benefit), ['Less scrap', 'Fewer calls', 'totalHard', 'totalSoft']);
    assertEqual(names(build('costs', { ...FULL, costs: withCost('scale', { name: '' }) }))[0], null);
    assertEqual(names(build('cautious', withLine('scrap', { name: '', goal: { instanceId: 'pc', goalId: 'g1' } })))[0], null);
  });

  test('lines that share a name, or have none, are neither compared nor offered as a single value', () => {
    for (const name of ['Twin', ' ']) {
      const cell = name.trim() || null;
      const benefits = structuredClone(FULL);
      const costs = { ...structuredClone(FULL), costs: structuredClone(COSTS) };
      for (const list of [benefits.benefits, costs.costs]) { list[0].name = name; list[1].name = name; }
      for (const before of /** @type {any[]} */ ([build('benefits', benefits), build('costs', costs)])) {
        const after = { ...before, rows: [before.rows[1], before.rows[0], ...before.rows.slice(2)] };
        const out = compareTables(before, after);
        assertDeepEqual(out?.ambiguous, [[cell]]);
        assertDeepEqual([out?.counts.values, out?.counts.rowsAdded, out?.counts.rowsRemoved], [0, 0, 0]);
        assertTrue(!valueChoices(before)?.rows.some((r) => Object.values(r)[0] === cell));
      }
    }
  });

  test('costs with sums and payback', () => {
    const table = build('costs', { ...FULL, costs: COSTS });
    assertDeepEqual(keys(table), ['cost', 'recurrence', 'planned:EUR', 'actual:EUR']);
    assertDeepEqual(table?.rows.slice(3), [
      ['totalOnce', null, 11750, 12780],
      ['totalYearly', null, 2000, 2000],
      ['payback', null, 11750 / 21500 * 12, 12780 / 21300 * 12],
    ]);
  });

  test('bookings of the benefit in the link, named by month', () => {
    const table = build('bookings', BOOKED, { params: { benefitId: 'scrap' } });
    assertDeepEqual(keys(table), ['benefit', 'month', 'unit', 'quantity', 'amount:EUR']);
    assertDeepEqual(table?.rows, [['Less scrap', '2026-01', 'pcs', 300, 750], ['Less scrap', '2026-02', 'pcs', null, null]]);
  });

  test('without the benefit or its bookings the link is empty, never another benefit', () => {
    assertEqual(build('bookings', BOOKED, { params: { benefitId: 'rework' } }), null);
    assertEqual(build('bookings', BOOKED, { params: { benefitId: 'gone' } }), null);
    assertEqual(build('bookings', BOOKED), null);
  });

  test('cautious values read the goal of the charter', () => {
    const table = build('cautious', LINKED);
    assertDeepEqual(keys(table), ['benefit', 'baseline', 'current', 'limit', 'factor', 'quantity', 'amount:EUR']);
    assertDeepEqual(table?.rows, [['Less scrap', 38, 33, 36, 0.4, 1280, 3200], ['totalHard', null, null, null, null, null, null]]);
    // The goal is gone: the line stays, its values are empty.
    assertTrue(!!build('cautious', LINKED, { src: charterSource({}) })?.rows[0].slice(1).every((v) => v === null));
  });

  test('nothing to show gives no table', () => {
    const EMPTY = { currency: 'EUR', benefits: [], costs: [] };
    assertDeepEqual([build('benefits', EMPTY), build('costs', EMPTY), build('cautious', FULL)], [null, null, null]);
  });

  test('selections of the bookings: the benefits that have some, by name', () => {
    const of = (/** @type {any} */ state) => selections.bookings(/** @type {any} */ ({ model: State.fromJSON(structuredClone(state)), t }));
    assertDeepEqual(of(BOOKED).map((s) => s.params), [{ benefitId: 'scrap' }]);
    assertDeepEqual(of(withLine('scrap', { name: ' ', bookings: bookings([2026, 1, 3]) })).map((s) => s.suffix), ['unnamedBenefit 1']);
    assertDeepEqual(of(FULL), []);
  });
});
