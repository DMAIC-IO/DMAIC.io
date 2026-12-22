/**
 * DatasetPicker — `syncValue()` while the picker has focus: the running choice
 * stays, and the row ids the model assigned are taken over only when every slot
 * of every row matches. Otherwise a position no longer names the same row, and
 * a row would get the id of another one.
 */
import { suite, test, assertDeepEqual, assertTrue, afterEach } from '../test-utils.js';
import { DatasetPicker } from '../../js/ui/dataset-picker.js';
import { withStoredWorksheetReader } from '../helpers/worksheet-reader.js';

const ref = (columnId) => ({ instanceId: 'ws-1', sheetId: 's1', columnId });
const row = (x, y, id) => ({ x: x && ref(x), y: y && ref(y), ...(id ? { id } : {}) });

function makeContext() {
  const columns = ['a', 'b', 'c'].map((id, i) => ({ id, shortName: `C${i + 1}`, type: 'numeric', values: [1, 2, 3] }));
  const ws = { sheets: [{ id: 's1', name: 'One', state: { rowCount: 3, columns } }] };
  const phases = { data: [{ moduleId: 'worksheet', instanceId: 'ws-1' }] };
  return {
    stateManager: withStoredWorksheetReader({
      get(path) {
        if (path === 'phases') return phases;
        if (path.startsWith('phases.')) return phases[path.slice(7)] ?? [];
        return undefined;
      },
      getModuleState: (id) => (id === 'ws-1' ? ws : null),
    }),
    eventBus: { on() {}, off() {} },
    i18n: { t: (k) => k },
  };
}

let host;
let picker;

/** Mount a picker with the given rows and focus its first select. */
function mountFocused(rows) {
  host = document.createElement('div');
  document.body.appendChild(host);
  picker = new DatasetPicker(host, makeContext(), { multi: true, slots: [{ key: 'x', label: 'X' }, { key: 'y', label: 'Y' }] });
  picker.value = rows;
  const select = host.querySelector('select');
  select.focus();
  assertTrue(document.activeElement === select, 'the picker has focus');
  return select;
}

/** Sync `incoming` into a focused picker holding `own`; its rows must stay as they are. */
function assertUntouched(own, incoming) {
  const select = mountFocused(own);
  const before = picker.value;
  picker.syncValue(incoming);
  assertDeepEqual(picker.value, before);
  assertTrue(document.activeElement === select, 'focus stays');
}

suite('DatasetPicker — syncValue with focus', () => {
  afterEach(() => {
    picker?.destroy(); picker = null;
    if (host) { host.remove(); host = null; }
  });

  test('matching rows: the ids of the model are taken over without a re-render', () => {
    const select = mountFocused([row('a', 'b', 'r1'), row('c', null)]);
    // A slot left out by the model equals an empty one.
    picker.syncValue([row('a', 'b', 'r1'), { x: ref('c'), id: 'r2' }]);
    assertDeepEqual(picker.value, [row('a', 'b', 'r1'), row('c', null, 'r2')]);
    assertTrue(document.activeElement === select, 'focus stays');
  });

  test('a removed row moves no id', () => {
    assertUntouched([row('a', 'b', 'r1'), row('b', 'c', 'r2')], [row('b', 'c', 'r2')]);
  });

  test('a removed last row keeps the ids, too', () => {
    assertUntouched([row('a', 'b'), row('b', 'c', 'r2')], [row('a', 'b', 'r1')]);
  });

  test('an inserted row moves no id', () => {
    assertUntouched([row('a', 'b', 'r1'), row('b', 'c', 'r2')],
      [row('c', 'a', 'r0'), row('a', 'b', 'r1'), row('b', 'c', 'r2')]);
  });

  test('reordered rows move no id', () => {
    assertUntouched([row('a', 'b', 'r1'), row('b', 'c', 'r2')], [row('b', 'c', 'r2'), row('a', 'b', 'r1')]);
  });

  test('one different slot blocks the ids of all rows', () => {
    assertUntouched([row('a', 'b'), row('b', 'c', 'r2')], [row('a', 'b', 'r1'), row('b', 'a', 'r3')]);
  });
});
