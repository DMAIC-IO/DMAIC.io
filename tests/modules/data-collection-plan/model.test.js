/**
 * Data collection plan: the model — defaults, plan rows, categories and
 * columns with their clean-up, marks, limits, invariants and their repair.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../../test-utils.js';
import { evaluateDerived } from '../../../js/core/derived.js';
import { State } from '../../../js/modules/data-collection-plan/domain/model.js';
import { S } from './fixtures.js';

/** @param {() => any} fn @returns {any} the thrown error */
function errorOf(fn) {
  try { fn(); } catch (err) { return err; }
  throw new Error('Expected function to throw');
}
/** @param {object} [data] @returns {any} */
const load = (data = S) => State.fromJSON(structuredClone(data));
/** @param {any} m @returns {any} the stored state without `_schema` */
function stored(m) {
  const { _schema, ...rest } = structuredClone(m.toJSON());
  return rest;
}

suite('Data collection plan model — plan rows', () => {
  test('a fresh state is empty, has one column and shows the plan', () => {
    const m = new State();
    assertDeepEqual(stored(m), { items: [], sheetTitle: '', categories: [], columns: [{ id: 'column-1', name: '' }], counts: {}, tab: 'plan' });
    assertEqual(m.hasContent(), false);
  });

  test('addItem appends an open row and returns its id', () => {
    const m = new State();
    const id = m.addItem({});
    assertDeepEqual(stored(m).items, [{
      id, metric: '', definition: '', dataType: '', source: '', sample: '', owner: '', period: '', msaStatus: 'open',
    }]);
  });

  test('moveItem puts a row at its end index, removeItem takes it out', () => {
    const m = new State();
    const [a, b, c] = [m.addItem({}), m.addItem({}), m.addItem({})];
    m.moveItem({ itemId: a, to: 2 });
    assertDeepEqual(m.items.map((x) => x.id), [b, c, a]);
    m.removeItem({ itemId: c });
    assertDeepEqual(m.items.map((x) => x.id), [b, a]);
    assertTrue(!!errorOf(() => m.removeItem({ itemId: c })));
  });

  test('at most 50 rows', () => {
    const m = new State();
    for (let i = 0; i < 50; i++) m.addItem({});
    assertEqual(errorOf(() => m.addItem({})).hintKey, 'maxItems');
  });
});

suite('Data collection plan model — categories and columns', () => {
  test('are appended without a name', () => {
    const m = new State();
    const row = m.addCategory({});
    const col = m.addColumn({});
    assertDeepEqual(stored(m).categories, [{ id: row, name: '' }]);
    assertDeepEqual(stored(m).columns, [{ id: 'column-1', name: '' }, { id: col, name: '' }]);
  });

  test('removing one removes its counts and keeps the others', () => {
    const m = load();
    m.removeCategory({ categoryId: 'late' });
    assertDeepEqual(stored(m).counts, { 'cold:night': 2 });
    const n = load();
    n.removeColumn({ columnId: 'night' });
    assertDeepEqual(stored(n).counts, { 'late:early': 3 });
  });

  test('the last column stays', () => {
    const m = new State();
    assertEqual(errorOf(() => m.removeColumn({ columnId: 'column-1' })).hintKey, 'lastColumn');
  });

  test('moveCategory keeps the counts', () => {
    const m = load();
    m.moveCategory({ categoryId: 'cold', to: 0 });
    assertDeepEqual(m.categories.map((x) => x.id), ['cold', 'late']);
    assertDeepEqual(stored(m).counts, S.counts);
  });

  test('at most 30 categories and 14 columns', () => {
    const m = new State();
    for (let i = 0; i < 30; i++) m.addCategory({});
    for (let i = 0; i < 13; i++) m.addColumn({});
    assertEqual(errorOf(() => m.addCategory({})).hintKey, 'maxCategories');
    assertEqual(errorOf(() => m.addColumn({})).hintKey, 'maxColumns');
  });
});

suite('Data collection plan model — marks', () => {
  const cell = { categoryId: 'cold', columnId: 'early' };

  test('addMark counts up from an empty cell, removeMark back to none', () => {
    const m = load();
    m.addMark(cell);
    m.addMark(cell);
    assertEqual(m.counts['cold:early'], 2);
    m.removeMark(cell);
    m.removeMark(cell);
    assertTrue(!('cold:early' in stored(m).counts), 'no marks are no entry');
  });

  test('removeMark on an empty cell and addMark above 9999 are refused', () => {
    const m = load();
    assertEqual(errorOf(() => m.removeMark(cell)).hintKey, 'noMarkHere');
    m.setCount({ ...cell, count: 9999 });
    assertEqual(errorOf(() => m.addMark(cell)).hintKey, 'countRejected');
    assertEqual(m.counts['cold:early'], 9999);
  });

  test('setCount writes a whole number, 0 empties the cell, anything else is refused', () => {
    const m = load();
    m.setCount({ ...cell, count: 12 });
    assertEqual(m.counts['cold:early'], 12);
    m.setCount({ ...cell, count: 0 });
    assertTrue(!('cold:early' in stored(m).counts));
    for (const count of [-1, 1.5, 10000]) assertTrue(!!errorOf(() => m.setCount({ ...cell, count })), String(count));
  });

  test('unknown ids are refused', () => {
    const m = load();
    assertTrue(!!errorOf(() => m.addMark({ categoryId: 'x', columnId: 'early' })));
    assertTrue(!!errorOf(() => m.addMark({ categoryId: 'late', columnId: 'x' })));
  });

  test('clearMarks keeps categories and columns', () => {
    const m = load();
    m.clearMarks({});
    assertDeepEqual(stored(m), { ...structuredClone(S), counts: {} });
  });

  test('derived: totals and the reason against a hand-over', () => {
    const d = evaluateDerived(load(), {});
    assertDeepEqual(d.totals, { rows: { late: 7, cold: 2 }, columns: { early: 3, night: 6 }, grand: 9 });
    assertEqual(d.handoverProblem, null);
  });
});

suite('Data collection plan model — repair', () => {
  /** @param {object} data @returns {{ m: any, repairs: string[] }} */
  function repaired(data) {
    /** @type {string[]} */
    const repairs = [];
    const m = State.fromJSON(structuredClone(data), { repair: true, onRepair: (/** @type {string} */ f) => repairs.push(f) });
    return { m, repairs };
  }

  test('a stored state loads unchanged', () => {
    const { m, repairs } = repaired(S);
    assertDeepEqual(repairs, []);
    assertDeepEqual(stored(m), structuredClone(S));
  });

  test('counts of unknown categories or columns go', () => {
    const { m } = repaired({ ...S, counts: { ...S.counts, 'gone:early': 1, 'late:gone': 1, late: 1, 'late:early:x': 1 } });
    assertDeepEqual(stored(m).counts, S.counts);
  });

  test('a duplicate id goes, a sheet without columns gets one', () => {
    const { m } = repaired({ ...S, categories: [...S.categories, { id: 'late', name: 'Twice' }] });
    assertDeepEqual(m.categories.map((x) => x.name), ['Late', 'Cold']);
    const n = repaired({ ...S, columns: [] }).m;
    assertEqual(n.columns.length, 1);
    assertDeepEqual(stored(n).counts, {});
  });
});
