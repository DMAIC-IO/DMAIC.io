/** Data collection plan: the check sheet as worksheet columns and the Pareto actions. */
import { suite, test, assertDeepEqual } from '../../test-utils.js';
import { paretoActions, worksheetColumns } from '../../../js/modules/data-collection-plan/domain/handover.js';
import { S } from './fixtures.js';

const H = { category: 'Category', column: 'Column', count: 'Count' };

suite('Data collection plan — hand-over', () => {
  test('one row per category and column, zeros included', () => {
    assertDeepEqual(worksheetColumns(S, H), [
      { name: 'Category', type: 'text', values: ['Late', 'Late', 'Cold', 'Cold'] },
      { name: 'Column', type: 'text', values: ['Early shift', 'Night shift', 'Early shift', 'Night shift'] },
      { name: 'Count', type: 'numeric', values: [3, 4, 0, 2] },
    ]);
  });

  test('a single unnamed column is left out, a named one stays', () => {
    const one = (name) => worksheetColumns({ ...S, columns: [{ id: 'early', name }] }, H).map((c) => c.name);
    assertDeepEqual(one(' '), ['Category', 'Count']);
    assertDeepEqual(one('Monday'), ['Category', 'Column', 'Count']);
  });

  test('the Pareto takes the category as x and the count as y', () => {
    const [add, set] = /** @type {any[]} */ (paretoActions({ phase: 'measure', sheetId: 's1', countIndex: 2 }));
    assertDeepEqual(add, { op: 'module.add', id: 'pareto', module: 'pareto', phase: 'measure' });
    const ws = { $from: 'ws', path: 'instanceId' };
    assertDeepEqual(set.values, {
      datasets: [{
        x: { instanceId: ws, sheetId: 's1', columnId: { $from: 'write', path: 'value.0' } },
        y: { instanceId: ws, sheetId: 's1', columnId: { $from: 'write', path: 'value.2' } },
        g: null,
      }],
      aggregation: 'sum',
    });
  });
});
