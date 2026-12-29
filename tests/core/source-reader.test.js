/**
 * Unit tests — reading worksheets through the registered reader (js/core/source-reader.js):
 * `readWorksheet`, `worksheetReadable`, `worksheetsReadable` and the touch hook.
 */
import { suite, test, assertEqual, assertDeepEqual, assertThrows } from '../test-utils.js';
import { registerReader, readWorksheet, setTouchHook, worksheetReadable, worksheetsReadable } from '../../js/core/source-reader.js';
import { useStoredWorksheetReader } from '../helpers/worksheet-reader.js';
import { STORED, recordingReader, strictStateManager } from '../helpers/reader-doubles.js';

suite('source-reader: readWorksheet', () => {
  test('readWorksheet liefert das Lesen, bei Fehler null', () => {
    const sm = strictStateManager({});
    registerReader(sm, recordingReader(STORED).read);
    assertEqual(readWorksheet(sm, 'ws-1').rowCount, 3);
    assertEqual(readWorksheet(sm, 'nope'), null);
    assertEqual(readWorksheet(sm, 'ws-1', { sheetId: 'nope' }), null);
  });

  test('ohne registrierten Leser wirft readWorksheet', () => {
    assertThrows(() => readWorksheet(strictStateManager({}), 'ws-1'), /worksheet reader not registered/);
  });

  test('ein reaktiver Proxy des stateManager (__v_raw) findet den Leser des rohen Objekts', () => {
    const sm = strictStateManager({});
    registerReader(sm, recordingReader(STORED).read);
    // So sieht ein Alpine-/Vue-Proxy aus: `__v_raw` liefert das rohe Objekt.
    const proxy = new Proxy(sm, { get: (t, k) => (k === '__v_raw' ? t : t[k]) });
    assertEqual(readWorksheet(proxy, 'ws-1').rowCount, 3);
  });
});

suite('source-reader: Abhängigkeits-Haken', () => {
  test('readWorksheet ruft touch(instanceId)', () => {
    const sm = strictStateManager({});
    registerReader(sm, recordingReader(STORED).read);
    const calls = [];
    const prev = setTouchHook((k) => calls.push(k));
    try {
      readWorksheet(sm, 'ws-1');
      assertDeepEqual(calls, ['ws-1']);
    } finally {
      setTouchHook(prev);
    }
  });
});

suite('source-reader: Lesbarkeit (not_loaded ist nicht „gelöscht“)', () => {
  test('worksheetReadable: false genau bei not_loaded', () => {
    const sm = strictStateManager({ data: [{ moduleId: 'worksheet', instanceId: 'ws-1' }] });
    registerReader(sm, recordingReader(STORED, 'not_loaded').read);
    assertEqual(worksheetReadable(sm, 'ws-1'), false);
    assertEqual(worksheetsReadable(sm), false);
  });

  test('worksheetReadable: geladen true; unbekannte Instanz true (ihr null ist verlässlich)', () => {
    const sm = strictStateManager({ data: [{ moduleId: 'worksheet', instanceId: 'ws-1' }] });
    const reader = recordingReader(STORED);
    registerReader(sm, reader.read);
    assertEqual(worksheetReadable(sm, 'ws-1'), true);
    assertEqual(worksheetReadable(sm, 'nope'), true);
    assertEqual(worksheetsReadable(sm), true);
    // Der Probelauf liest keine Spalte.
    assertDeepEqual(reader.calls[0], ['ws-1', { columns: [] }]);
  });

  test('worksheetsReadable ohne Arbeitsblatt: true, ohne Lesen', () => {
    const sm = strictStateManager({ data: [{ moduleId: 'sipoc', instanceId: 'si' }] });
    const reader = recordingReader(STORED, 'not_loaded');
    registerReader(sm, reader.read);
    assertEqual(worksheetsReadable(sm), true);
    assertEqual(reader.calls.length, 0);
  });

  test('ohne registrierten Leser wirft worksheetReadable', () => {
    const sm = strictStateManager({});
    assertThrows(() => worksheetReadable(sm, 'ws-1'), /worksheet reader not registered/);
  });

  test('worksheetsReadable touch(\'#list\'), worksheetReadable touch(instanceId)', () => {
    const sm = strictStateManager({ data: [{ moduleId: 'worksheet', instanceId: 'ws-1' }] });
    registerReader(sm, recordingReader(STORED).read);
    const calls = [];
    const prev = setTouchHook((k) => calls.push(k));
    try {
      worksheetsReadable(sm);
      assertDeepEqual(calls, ['#list', 'ws-1']);
    } finally {
      setTouchHook(prev);
    }
  });
});

suite('Test-Helfer useStoredWorksheetReader — wie readSync', () => {
  test('Instanz in einer Phase ohne gespeicherten Stand: liest wie readStored(null), ohne Blätter', () => {
    const phases = { data: [{ moduleId: 'worksheet', instanceId: 'ws-empty' }] };
    const sm = {
      get: (p) => (p === 'phases' ? phases : (p.startsWith('phases.') ? phases[p.slice(7)] ?? [] : undefined)),
      getModuleState: () => null,
    };
    useStoredWorksheetReader(sm);
    const out = readWorksheet(sm, 'ws-empty');
    assertDeepEqual(out.sheets, []);
    assertEqual(out.rowCount, 0);
    assertEqual(worksheetReadable(sm, 'ws-empty'), true);
  });

  test('Id in keiner Phase: unknown_instance (readWorksheet null), auch wenn ein Stand da ist', () => {
    const sm = {
      get: (p) => (p === 'phases' ? {} : undefined),
      getModuleState: () => STORED['ws-1'],
    };
    useStoredWorksheetReader(sm);
    assertEqual(readWorksheet(sm, 'ws-1'), null);
  });
});
