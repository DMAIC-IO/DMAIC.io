/**
 * DatasetPicker — collapsible dataset blocks (multi mode). The state is view
 * only: it lives in the picker, follows its row and is never part of `value`.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue, afterEach } from '../test-utils.js';
import { DatasetPicker } from '../../js/ui/dataset-picker.js';
import { withStoredWorksheetReader } from '../helpers/worksheet-reader.js';

function makeContext() {
  const ws = { sheets: [{ id: 's1', name: 'Eins', state: { rowCount: 3, columns: [
    { id: 'a', shortName: 'C1', name: 'Temperatur', type: 'numeric', values: [1, 2, 3] },
    { id: 'b', shortName: 'C2', name: 'Druck', type: 'numeric', values: [4, 5, 6] },
  ] } }] };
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
    i18n: { t: (k, vars) => (vars?.n ? `${k}#${vars.n}` : k) },
  };
}

const SLOTS = [
  { key: 'x', label: 'X', types: ['numeric'] },
  { key: 'y', label: 'Y', types: ['numeric'] },
];

let host;
let changes;
const mount = (opts = {}) => {
  host = document.createElement('div');
  document.body.appendChild(host);
  changes = [];
  return new DatasetPicker(host, makeContext(), { multi: true, slots: SLOTS, onChange: (v) => changes.push(v), ...opts });
};
const items = () => [...host.querySelectorAll('.ds-picker__item')];
const toggle = (i) => host.querySelector(`[data-action="toggle-dataset"][data-ds-idx="${i}"]`);
const collapsed = (i) => items()[i].classList.contains('ds-picker__item--collapsed');
const ref = (columnId) => ({ instanceId: 'ws-1', sheetId: 's1', columnId });
const add = () => host.querySelector('[data-action="add-dataset"]').click();

suite('DatasetPicker — einklappbare Datensätze', () => {
  afterEach(() => { if (host) { host.remove(); host = null; } });

  test('ein einzelner Datensatz hat keinen Einklapp-Knopf', () => {
    const p = mount();
    assertEqual(toggle(0), null);
    p.destroy();
  });

  test('mit zwei Datensätzen steht der Knopf ganz links, das × ganz rechts', () => {
    const p = mount();
    add();
    const header = items()[0].querySelector('.ds-picker__header');
    assertTrue(header.firstElementChild.matches('[data-action="toggle-dataset"]'), 'toggle first');
    assertTrue(header.lastElementChild.matches('[data-action="remove-dataset"]'), 'remove last');
    assertEqual(toggle(0).getAttribute('aria-expanded'), 'true');
    assertEqual(toggle(0).querySelector('.icon').dataset.icon, 'nav.expand-down');
    assertEqual(toggle(0).getAttribute('aria-label'), 'ui.datasetPicker.collapse');
    p.destroy();
  });

  test('Klick klappt ein und wieder aus, ohne onChange', () => {
    const p = mount();
    add();
    const before = changes.length;
    toggle(1).click();
    assertTrue(collapsed(1), 'collapsed');
    assertEqual(collapsed(0), false);
    assertEqual(toggle(1).getAttribute('aria-expanded'), 'false');
    assertEqual(toggle(1).querySelector('.icon').dataset.icon, 'nav.expand-right');
    assertEqual(toggle(1).getAttribute('aria-label'), 'ui.datasetPicker.expand');
    assertEqual(changes.length, before, 'no onChange');
    toggle(1).click();
    assertEqual(collapsed(1), false);
    p.destroy();
  });

  test('Klick auf den Titel klappt ebenfalls', () => {
    const p = mount();
    add();
    items()[0].querySelector('.ds-picker__title').click();
    assertTrue(collapsed(0));
    p.destroy();
  });

  test('eingeklappt zeigt die Kopfzeile die gewählten Spalten', () => {
    const p = mount();
    p.value = [{ x: ref('a'), y: ref('b') }, { x: null, y: null }];
    toggle(0).click();
    toggle(1).click();
    const s0 = items()[0].querySelector('.ds-picker__summary');
    assertEqual(s0.textContent, 'C1 Temperatur · C2 Druck');
    assertEqual(s0.getAttribute('title'), 'C1 Temperatur · C2 Druck');
    assertEqual(items()[1].querySelector('.ds-picker__summary').textContent, '');
    p.destroy();
  });

  test('aufgeklappt gibt es keine Zusammenfassung', () => {
    const p = mount();
    add();
    assertEqual(host.querySelector('.ds-picker__summary'), null);
    p.destroy();
  });

  test('Entfernen verschiebt den Zustand mit seiner Zeile', () => {
    const p = mount();
    add();
    add();
    toggle(2).click();
    host.querySelector('[data-action="remove-dataset"][data-ds-idx="0"]').click();
    assertEqual(collapsed(0), false);
    assertTrue(collapsed(1), 'former row 2 stays collapsed');
    p.destroy();
  });

  test('ein neuer Datensatz ist aufgeklappt, die übrigen bleiben', () => {
    const p = mount();
    add();
    toggle(0).click();
    add();
    assertTrue(collapsed(0));
    assertEqual(collapsed(2), false);
    p.destroy();
  });

  test('value = mit gleichen ids behält den Zustand, auch bei neuer Reihenfolge', () => {
    const p = mount();
    p.value = [{ id: 'r1', x: ref('a'), y: null }, { id: 'r2', x: null, y: null }];
    toggle(0).click();
    p.value = [{ id: 'r2', x: null, y: null }, { id: 'r1', x: ref('a'), y: ref('b') }];
    assertEqual(collapsed(0), false);
    assertTrue(collapsed(1), 'r1 keeps its state');
    p.destroy();
  });

  test('bleibt nur ein Datensatz, ist er aufgeklappt', () => {
    const p = mount();
    add();
    toggle(1).click();
    host.querySelector('[data-action="remove-dataset"][data-ds-idx="0"]').click();
    assertEqual(collapsed(0), false);
    assertEqual(toggle(0), null);
    p.destroy();
  });

  test('der Zustand steht nicht im Wert', () => {
    const p = mount();
    add();
    toggle(0).click();
    assertDeepEqual(p.value, [{ x: null, y: null }, { x: null, y: null }]);
    p.destroy();
  });
});
