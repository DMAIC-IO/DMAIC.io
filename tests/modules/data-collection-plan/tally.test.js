/** Data collection plan: totals, bundles of five and the reasons against a hand-over. */
import { suite, test, assertEqual, assertDeepEqual } from '../../test-utils.js';
import { bundles, handoverProblem, totals } from '../../../js/modules/data-collection-plan/domain/tally.js';
import { S } from './fixtures.js';

const named = (...names) => names.map((name, i) => ({ id: `x${i}`, name }));

suite('Data collection plan — totals', () => {
  test('per category, per column and overall; an empty cell counts 0', () => {
    assertDeepEqual(totals(S), { rows: { late: 7, cold: 2 }, columns: { early: 3, night: 6 }, grand: 9 });
  });

  test('without categories all totals are 0', () => {
    assertDeepEqual(totals({ ...S, categories: [], counts: {} }), { rows: {}, columns: { early: 0, night: 0 }, grand: 0 });
  });
});

suite('Data collection plan — bundles of five', () => {
  test('full bundles first, then the rest', () => {
    assertDeepEqual(bundles(0), []);
    assertDeepEqual(bundles(4), [4]);
    assertDeepEqual(bundles(5), [5]);
    assertDeepEqual(bundles(13), [5, 5, 3]);
    assertDeepEqual(bundles(50).length, 10);
  });

  test('above 50 there is nothing to draw', () => {
    assertDeepEqual(bundles(51), []);
  });
});

suite('Data collection plan — reasons against a hand-over', () => {
  /** @param {object} over */
  const problem = (over) => {
    const s = { ...S, ...over };
    // One mark in the first cell, unless the case brings its own counts.
    const counts = 'counts' in over ? s.counts : { [`${s.categories[0].id}:${s.columns[0].id}`]: 1 };
    return handoverProblem({ ...s, counts });
  };

  test('a named check sheet with marks can be handed over', () => assertEqual(problem({}), null));

  test('no categories, no marks', () => {
    assertEqual(problem({ categories: [], counts: {} }), 'noCategories');
    assertEqual(problem({ counts: {} }), 'noMarks');
  });

  test('unnamed and duplicate categories; spaces around a name do not count', () => {
    assertEqual(problem({ categories: named('Late', '  ') }), 'unnamedCategory');
    assertEqual(problem({ categories: named('Late', ' Late ') }), 'duplicateCategory');
  });

  test('unnamed and duplicate columns; a single column may stay unnamed', () => {
    assertEqual(problem({ columns: named('Early', '') }), 'unnamedColumn');
    assertEqual(problem({ columns: named('Early', 'Early') }), 'duplicateColumn');
    assertEqual(problem({ columns: named('') }), null);
  });
});
