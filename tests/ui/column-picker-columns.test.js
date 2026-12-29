/**
 * Unit tests — column lookups of the column picker (js/ui/column-picker.js):
 * `discoverColumns`, `getColumnValues` and `getColumnName`.
 */
import { suite, test, assertEqual, assertDeepEqual, assertThrows } from '../test-utils.js';
import { discoverColumns, getColumnName, getColumnValues } from '../../js/ui/column-picker.js';
import { registerReader, setTouchHook } from '../../js/core/source-reader.js';
import { useStoredWorksheetReader } from '../helpers/worksheet-reader.js';
import { STORED, recordingReader, strictStateManager } from '../helpers/reader-doubles.js';

// ── Mock stateManager backed by a single worksheet ──────────────────────────

function makeStateManager(columns) {
  const rowCount = Math.max(0, ...columns.map(c => c.values?.length ?? 0));
  const wsState = {
    sheets: [{ id: 'sheet-1', name: 'Tabelle', state: { rowCount, columns } }],
  };
  const phases = { measure: [{ moduleId: 'worksheet', instanceId: 'ws-1' }] };
  const sm = {
    get(path) {
      if (path === 'phases') return phases;
      if (path.startsWith('phases.')) return phases[path.slice('phases.'.length)] ?? [];
      return undefined;
    },
    getModuleState(id) {
      return id === 'ws-1' ? wsState : null;
    },
  };
  useStoredWorksheetReader(sm);
  return sm;
}

const REF = (columnId, over = {}) => ({
  instanceId: 'ws-1', sheetId: 'sheet-1', columnId, ...over,
});

function sm() {
  return makeStateManager([
    { id: 'c-x', name: 'X', shortName: 'X', type: 'numeric', values: [1, 2, 3] },
    { id: 'c-cat', name: 'Cat', shortName: 'C', type: 'text', values: ['a', 'b'] },
    { id: 'c-empty', name: 'E', shortName: 'E', type: 'numeric' }, // no values key
  ]);
}

suite('column-picker: discoverColumns', () => {
  test('alle Spalten mit valueCount, Filter nach Typ und Anzahl', () => {
    const all = discoverColumns(sm());
    assertDeepEqual(all.map(c => [c.columnId, c.valueCount, c.shortName, c.sheetName]), [
      ['c-x', 3, 'X', 'Tabelle'], ['c-cat', 2, 'C', 'Tabelle'], ['c-empty', 0, 'E', 'Tabelle'],
    ]);
    assertDeepEqual(discoverColumns(sm(), { types: ['numeric'], minCount: 1 }).map(c => c.columnId), ['c-x']);
    assertDeepEqual(discoverColumns(sm(), { maxCount: 2 }).map(c => c.columnId), ['c-cat', 'c-empty']);
  });
});

suite('column-picker: getColumnValues', () => {
  test('returns the raw values array', () => {
    assertEqual(JSON.stringify(getColumnValues(sm(), REF('c-x'))), '[1,2,3]');
  });

  test('column without a values key → rowCount empty cells (read form P3)', () => {
    // Das Lesen liefert genau rowCount Einträge; fehlende Zellen sind null.
    assertEqual(JSON.stringify(getColumnValues(sm(), REF('c-empty'))), '[null,null,null]');
  });

  test('unresolvable ref → []', () => {
    assertEqual(JSON.stringify(getColumnValues(sm(), REF('nope'))), '[]');
  });

  test('null ref → []', () => {
    assertEqual(JSON.stringify(getColumnValues(sm(), null)), '[]');
  });

  test('keeps null/empty cells in place (no filtering)', () => {
    const m = makeStateManager([
      { id: 'c', name: 'C', shortName: 'C', type: 'numeric', values: [1, null, '', 4] },
    ]);
    assertEqual(JSON.stringify(getColumnValues(m, REF('c'))), '[1,null,"",4]');
  });

  test('missing instance, sheet or stateManager → []', () => {
    assertDeepEqual(getColumnValues(sm(), REF('c-x', { instanceId: 'nope' })), []);
    assertDeepEqual(getColumnValues(sm(), REF('c-x', { sheetId: 'nope' })), []);
    assertDeepEqual(getColumnValues(null, REF('c-x')), []);
  });

  test('getColumnName: name of the column, ? without one', () => {
    assertEqual(getColumnName(sm(), REF('c-cat')), 'Cat');
    assertEqual(getColumnName(sm(), REF('nope')), '?');
    assertEqual(getColumnName(sm(), null), '?');
  });
});

suite('column-picker: Leser über readSync', () => {
  test('getColumnValues ruft genau readSync(instanceId, { sheetId, columns: [columnId] })', () => {
    const sm = strictStateManager({ data: [{ moduleId: 'worksheet', instanceId: 'ws-1' }] });
    const reader = recordingReader(STORED);
    registerReader(sm, reader.read);
    const values = getColumnValues(sm, REF('c-x'));
    assertDeepEqual(reader.calls, [['ws-1', { sheetId: 'sheet-1', columns: ['c-x'] }]]);
    assertDeepEqual(values, [1, null, 3]);
  });

  test('getColumnValues ohne sheetId → [], ohne Lesen', () => {
    const sm = strictStateManager({});
    const reader = recordingReader(STORED);
    registerReader(sm, reader.read);
    assertDeepEqual(getColumnValues(sm, { instanceId: 'ws-1', columnId: 'c-x' }), []);
    assertEqual(reader.calls.length, 0);
  });

  for (const code of ['unknown_column', 'not_loaded', 'unknown_instance']) {
    test(`wirft der Leser ${code} → getColumnValues [], getColumnName ?`, () => {
      const sm = strictStateManager({});
      registerReader(sm, recordingReader(STORED, code).read);
      assertEqual(getColumnName(sm, REF('c-x')), '?');
      assertDeepEqual(getColumnValues(sm, REF('c-x')), []);
    });
  }

  test('ohne registrierten Leser wirft getColumnValues', () => {
    assertThrows(() => getColumnValues(strictStateManager({}), REF('c-x')), /worksheet reader not registered/);
  });

  test('discoverColumns liest über den Leser, nicht über getModuleState', () => {
    const states = {
      'ws-1': STORED['ws-1'],
      'ws-2': { sheets: [
        { id: 's-a', name: 'Leer', state: null },
        { id: 's-b', name: 'Zwei', state: { rowCount: 2, columns: [{ id: 'k', name: '', shortName: 'K', type: 'numeric', values: [5, 6] }] } },
      ] },
    };
    const sm = strictStateManager({
      data: [{ moduleId: 'worksheet', instanceId: 'ws-1' }, { moduleId: 'sipoc', instanceId: 'si' }],
      measure: [{ moduleId: 'worksheet', instanceId: 'ws-2' }],
    });
    registerReader(sm, recordingReader(states).read);
    assertDeepEqual(discoverColumns(sm, { types: ['numeric'] }), [
      { instanceId: 'ws-1', sheetId: 'sheet-1', sheetName: 'Tabelle', columnId: 'c-x', columnName: 'X', shortName: 'X', type: 'numeric', valueCount: 2 },
      { instanceId: 'ws-2', sheetId: 's-b', sheetName: 'Zwei', columnId: 'k', columnName: '', shortName: 'K', type: 'numeric', valueCount: 2 },
    ]);
  });

  test('discoverColumns ruft touch(\'#list\') und touch(instanceId)', () => {
    const calls = [];
    const prev = setTouchHook((k) => calls.push(k));
    try {
      discoverColumns(sm());
      assertEqual(calls[0], '#list');
      assertEqual(calls.includes('ws-1'), true);
    } finally {
      setTouchHook(prev);
    }
  });
});

suite('column-picker: discoverColumns liest sparsam (Leistung)', () => {
  test('erstes Blatt: Kopf aus dem ersten Lesen, je weiteres Blatt ein Kopf-Lesen, nie Werte', () => {
    const states = { 'ws-1': { sheets: [
      ...STORED['ws-1'].sheets,
      { id: 's-2', name: 'Zwei', state: { rowCount: 1, columns: [{ id: 'k', name: '', shortName: 'K', type: 'numeric', values: [5] }] } },
    ] } };
    const sm = strictStateManager({ data: [{ moduleId: 'worksheet', instanceId: 'ws-1' }] });
    const reader = recordingReader(states);
    registerReader(sm, reader.read);
    const cols = discoverColumns(sm);
    assertDeepEqual(cols.map(c => c.columnId), ['c-x', 'c-cat', 'k']);
    assertDeepEqual(reader.calls, [
      ['ws-1', undefined],
      ['ws-1', { sheetId: 's-2' }],
    ]);
  });
});
