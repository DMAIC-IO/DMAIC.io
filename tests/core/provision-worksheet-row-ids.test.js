/**
 * provisionWorksheet() stores an example worksheet as new content: every
 * sheet gets one row id per row (worksheet row ids), the input stays unchanged.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../test-utils.js';
import { provisionWorksheet } from '../../js/core/examples-registry.js';

function makeContext() {
  const phases = { data: [] };
  const states = {};
  return {
    stateManager: {
      get: (key) => (key === 'phases' ? phases : phases[key.split('.')[1]] ?? []),
      set: (key, value) => { phases[key.split('.')[1]] = value; },
      setModuleState: (id, state) => { states[id] = state; },
    },
    eventBus: { emit: () => {} },
    _phases: phases,
    _states: states,
  };
}

suite('provisionWorksheet row ids', () => {
  test('old-form sheets get one id per row (rowCount or longest column)', () => {
    const ctx = makeContext();
    const ws = {
      sheets: [
        { id: 'a', name: 'A', state: { rowCount: 3, columns: [{ id: 'c', values: [1] }] } },
        { id: 'b', name: 'B', state: { columns: [{ id: 'c', values: [1, 2] }, { id: 'd', values: [1, 2, 3, 4] }] } },
      ],
      activeSheetId: 'a',
    };
    const before = JSON.stringify(ws);
    const { instanceId } = provisionWorksheet(ctx, ws);
    const stored = ctx._states[instanceId];
    assertEqual(stored.sheets[0].state.rowIds.length, 3);
    assertEqual(stored.sheets[1].state.rowIds.length, 4);
    assertEqual(new Set(stored.sheets[1].state.rowIds).size, 4);
    assertEqual(JSON.stringify(ws), before, 'input unchanged');
  });

  test('current-form sheets get data.rowIds; existing ids stay', () => {
    const ctx = makeContext();
    const ws = {
      _schema: { version: '1.1' },
      sheets: [
        { id: 'a', name: 'A', columns: [], formulas: {}, data: { rowCount: 2, columns: [] } },
        { id: 'b', name: 'B', columns: [], formulas: {}, data: { rowCount: 1, columns: [], rowIds: ['x'] } },
      ],
      activeSheetId: 'a',
    };
    const { instanceId } = provisionWorksheet(ctx, ws);
    const stored = ctx._states[instanceId];
    assertEqual(stored.sheets[0].data.rowIds.length, 2);
    assertDeepEqual(stored.sheets[1].data.rowIds, ['x']);
    assertTrue(stored.sheets[0].data.rowIds.every((id) => typeof id === 'string' && id !== ''));
  });
});
