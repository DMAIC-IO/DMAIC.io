/**
 * ColumnPicker — `refresh()` im Vorladefenster: solange der Arbeitsblatt-Code
 * nicht geladen ist (`readSync` meldet `not_loaded`), heißt eine fehlende
 * Spalte „weiß ich nicht", nicht „gelöscht". Der Picker zeichnet nur.
 * Danach: a selected column that is gone or no longer fits stays selected.
 */
import { suite, test, assertEqual, assertDeepEqual, afterEach } from '../test-utils.js';
import { ColumnPicker } from '../../js/ui/column-picker.js';
import { registerWorksheetReader } from '../../js/core/worksheet-columns.js';
import { readWorksheetState } from '../helpers/legacy-worksheet-read.js';

const REF_A = { instanceId: 'ws-1', sheetId: 's1', columnId: 'a' };
const REF_GONE = { instanceId: 'ws-1', sheetId: 's1', columnId: 'gone' };

/** Kontext mit einem Leser, der bis `loaded = true` wie `readSync` `not_loaded` wirft. */
function makeContext() {
  const ws = {
    sheets: [{ id: 's1', name: 'Eins', state: { rowCount: 3, columns: [
      { id: 'a', shortName: 'C1', type: 'numeric', values: [1, 2, 3] },
    ] } }],
  };
  const phases = { data: [{ moduleId: 'worksheet', instanceId: 'ws-1' }] };
  const handlers = [];
  const state = { loaded: false };
  const stateManager = {
    get(path) {
      if (path === 'phases') return phases;
      if (path.startsWith('phases.')) return phases[path.slice(7)] ?? [];
      return undefined;
    },
    getModuleState: (id) => (id === 'ws-1' ? ws : null),
  };
  registerWorksheetReader(stateManager, (id, options) => {
    if (!state.loaded) throw Object.assign(new Error('not_loaded'), { code: 'not_loaded' });
    return readWorksheetState(stateManager.getModuleState(id), options);
  });
  return {
    state,
    ctx: {
      stateManager,
      eventBus: {
        on: (n, fn) => handlers.push([n, fn]),
        off: (n, fn) => { const i = handlers.findIndex(([a, f]) => a === n && f === fn); if (i >= 0) handlers.splice(i, 1); },
        emit: (n, p) => { for (const [a, f] of [...handlers]) if (a === n) f(p); },
      },
      i18n: { t: (k) => k },
    },
  };
}

let host;
let picker;

/** @param {object} options @returns {{ state: { loaded: boolean }, ctx: any, changes: any[] }} */
function mount(options) {
  const h = makeContext();
  const changes = [];
  host = document.createElement('div');
  document.body.appendChild(host);
  picker = new ColumnPicker(host, h.ctx, { ...options, onChange: (v) => changes.push(v) });
  return { ...h, changes };
}

suite('ColumnPicker — refresh im Vorladefenster (not_loaded)', () => {
  afterEach(() => {
    picker?.destroy(); picker = null;
    if (host) { host.remove(); host = null; }
  });

  test('single: nicht geladen → Auswahl bleibt, kein onChange', () => {
    const h = mount({ mode: 'single', types: ['numeric'] });
    picker.value = REF_A;
    picker.refresh();
    h.ctx.eventBus.emit('worksheet:dataChanged', { instanceId: 'ws-1' });
    h.ctx.eventBus.emit('state:saved');
    assertEqual(h.changes.length, 0);
    assertDeepEqual(picker.value, REF_A);
  });

  test('multi: nicht geladen → alle gespeicherten Schlüssel bleiben, kein onChange', () => {
    const h = mount({ mode: 'multi', types: ['numeric'] });
    picker.value = [REF_A, REF_GONE];
    picker.refresh();
    assertEqual(h.changes.length, 0);
    assertDeepEqual(picker.value, [REF_A, REF_GONE]);
  });

  test('after loading, a column that does not exist stays selected', () => {
    const h = mount({ mode: 'multi', types: ['numeric'] });
    picker.value = [REF_A, REF_GONE];
    h.state.loaded = true;
    h.ctx.eventBus.emit('worksheet:dataChanged', { instanceId: 'ws-1', reason: 'preload' });
    assertEqual(h.changes.length, 0);
    assertDeepEqual(picker.value, [REF_A, REF_GONE]);
  });

  test('nach dem Laden: eine vorhandene Auswahl bleibt ohne onChange', () => {
    const h = mount({ mode: 'single', types: ['numeric'] });
    picker.value = REF_A;
    h.state.loaded = true;
    picker.refresh();
    assertEqual(h.changes.length, 0);
    assertDeepEqual(picker.value, REF_A);
    assertEqual(host.querySelector('select').value, 'ws-1|s1|a');
  });
});

suite('ColumnPicker — selected column gone or no longer fitting', () => {
  afterEach(() => {
    picker?.destroy(); picker = null;
    if (host) { host.remove(); host = null; }
  });

  /** A picker over a loaded worksheet with the column `a`. */
  const loaded = (options) => {
    const h = mount({ types: ['numeric'], ...options });
    h.state.loaded = true;
    return h;
  };

  test('single: the reference stays, the list names the missing column', () => {
    const h = loaded({ mode: 'single' });
    picker.value = REF_GONE;
    picker.refresh();
    assertEqual(h.changes.length, 0);
    assertDeepEqual(picker.value, REF_GONE);
    const select = host.querySelector('select');
    assertEqual(select.value, 'ws-1|s1|gone');
    assertEqual(select.selectedOptions[0].textContent, 'ui.columnPicker.missing');
  });

  test('single: the user can clear a missing column, also without any other column', () => {
    const h = loaded({ mode: 'single', types: ['currency'] });
    picker.value = REF_GONE;
    picker.refresh();
    const select = host.querySelector('select');
    assertEqual(select.disabled, false);
    select.value = '';
    select.dispatchEvent(new Event('change'));
    assertDeepEqual(h.changes, [null]);
  });

  test('single: a column with too few values stays and is named as not suitable', () => {
    const h = loaded({ mode: 'single', minCount: 5 });
    picker.value = REF_A;
    picker.refresh();
    assertEqual(h.changes.length, 0);
    assertEqual(host.querySelector('select').selectedOptions[0].textContent, 'ui.columnPicker.unsuitable');
  });

  test('multi: the missing column keeps its ticked box; unticking removes it', () => {
    const h = loaded({ mode: 'multi' });
    picker.value = [REF_A, REF_GONE];
    picker.refresh();
    assertEqual(h.changes.length, 0);
    const box = host.querySelector('input[data-col-key="ws-1|s1|gone"]');
    assertEqual(box.checked, true);
    box.checked = false;
    box.dispatchEvent(new Event('change'));
    assertDeepEqual(h.changes, [[REF_A]]);
  });

  test('a column the filter rules out is discarded as before', () => {
    const h = loaded({ mode: 'single', filter: (c) => c.columnId !== 'a' });
    picker.value = REF_A;
    picker.refresh();
    assertDeepEqual(h.changes, [null]);
    assertEqual(picker.value, null);
  });
});
