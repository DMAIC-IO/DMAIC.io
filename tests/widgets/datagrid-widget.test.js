/**
 * Widget datagrid über `table()` (P7): Ansicht und Bedienung des Rasters an
 * einem Model mit `TableData`. Eingaben gehen als Kommandos (Rolle →
 * `config.commands`, `config.commandArgs` eingemischt) hinaus, das Widget
 * zeichnet nach `$tableRev` neu und ändert nie selbst Daten. Die Altform
 * `config.rows` ist entfernt und wirft.
 */
import Alpine from '../../vendor/alpinejs/csp.js';
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../test-utils.js';
import { registerWidgetDirective } from '../../js/core/widget-directive.js';
import { WIDGETS } from '../../js/widgets/registry.js';
import {
  defineModel, command, list, text, number, map, object, table, markTableChanged, recordInverse,
  setCommandObserver, setHistoryMode,
} from '../../js/core/model.js';

const loads = [];
for (const f of ['datagrid.css', 'view/grid-view.css']) {
  const l = document.createElement('link');
  l.rel = 'stylesheet';
  l.href = new URL(`../../js/core/datagrid/${f}`, import.meta.url).href;
  loads.push(new Promise((res) => { l.onload = res; l.onerror = res; }));
  document.head.appendChild(l);
}
const cssReady = Promise.all(loads);

const i18n = { t: (k) => k, getLanguage: () => 'en' };
const flush = () => new Promise((r) => setTimeout(r, 0));
const settle = async () => { for (let i = 0; i < 4; i++) await flush(); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** Spaltenköpfe in Model-Form: Sperre in `meta`. */
const COLS = [
  { id: 'a', name: 'Wert', shortName: 'A', type: 'numeric', format: {}, meta: null },
  { id: 'b', name: 'Text', shortName: 'B', type: 'text', format: {}, meta: null },
  { id: 'c', name: 'Lauf', shortName: 'C', type: 'numeric', format: {}, meta: { lock: 'hard', reason: 'run-order' } },
];

/** Zellwert aus der Eingabe; Zahlspalten lehnen nicht lesbare Eingaben ab. */
function cellOf(type, raw) {
  if (raw == null || raw === '') return null;
  if (type !== 'numeric') return String(raw);
  const n = Number(String(raw).replace(',', '.'));
  if (!Number.isFinite(n)) throw new Error(`invalid number "${raw}"`);
  return n;
}
const asText = (v) => (v == null ? null : String(v));

/** Aufrufe der Kommandos, je Test geleert. */
const calls = [];
/** A command that only records its call (roles whose effect is not under test). */
const recorded = (name, params) => command({
  params: { sheetId: text(), ...params },
  run(args) { calls.push([name, args]); },
});
const index = () => number({ integer: true, min: 0 });
/** performance.now() je gridView-Meldung, parallel zu `calls`. */
const keepViewAt = [];
const Sheet = defineModel({
  fields: { data: table() },
  commands: {
    setCells: command({
      params: { sheetId: text(), columnId: text(), startRow: number({ integer: true, min: 0 }), values: list(text({ nullable: true })) },
      run({ sheetId, columnId, startRow, values }) {
        const c = COLS.findIndex((x) => x.id === columnId);
        const next = values.map((v) => cellOf(COLS[c].type, v));
        calls.push(['setCells', { sheetId, columnId, startRow, values }]);
        const col = this.data.columns[c];
        const old = next.map((_, i) => asText(col[startRow + i]));
        next.forEach((v, i) => { col[startRow + i] = v; });
        recordInverse(this, { type: 'setCells', sheetId, columnId, startRow, values: old });
        markTableChanged(this, this.data);
      },
    }),
    pasteBlock: command({
      params: { sheetId: text(), columnId: text(), startRow: number({ integer: true, min: 0 }), rows: list(list(text({ nullable: true }))) },
      run({ sheetId, columnId, startRow, rows }) {
        calls.push(['pasteBlock', { sheetId, columnId, startRow, rows }]);
        const c0 = COLS.findIndex((x) => x.id === columnId);
        const next = rows.map((line) => line.map((v, j) => cellOf(COLS[c0 + j].type, v)));
        const old = next.map((line, i) => line.map((_, j) => asText(this.data.columns[c0 + j][startRow + i])));
        next.forEach((line, i) => line.forEach((v, j) => { this.data.columns[c0 + j][startRow + i] = v; }));
        recordInverse(this, { type: 'pasteBlock', sheetId, columnId, startRow, rows: old });
        markTableChanged(this, this.data);
      },
    }),
    onMenu: command({
      params: { sheetId: text(), id: text(), columnId: text(), row: number({ integer: true, min: 0 }) },
      run(args) { calls.push(['onMenu', args]); },
    }),
    clearRange: recorded('clearRange', { c0: index(), r0: index(), c1: index(), r1: index() }),
    sortRows: recorded('sortRows', { columnId: text(), direction: text() }),
    renameColumn: recorded('renameColumn', { columnId: text(), name: text() }),
    removeColumn: recorded('removeColumn', { columnId: text() }),
    onOpen: command({
      params: { sheetId: text() },
      run(args) { calls.push(['onOpen', args]); },
    }),
    keepView: command({
      params: {
        sheetId: text(),
        colWidths: map(text(), number()),
        selection: object({
          startCol: number(), startRow: number(), endCol: number(), endRow: number(),
          activeCol: number(), activeRow: number(), extraCols: list(number()),
        }, { nullable: true }),
      },
      run(args) { calls.push(['keepView', args]); keepViewAt.push(performance.now()); },
    }),
  },
});

/** Wirte der bisherigen Tests; der nächste baut sie ab. */
const hosts = [];

/**
 * Wirt wie createModule: `_ui` mit Model, Diensten und leeren Viewmodel-Kommandos.
 * @param {object} [opts] `config`: Felder, die die Vorgabe-config ergänzen; `attrs`: Bindungen statt der Vorgabe;
 *   `columns`, `data` (drei Zeilen), `lang`, `dialog`: statt der Vorgabe
 */
async function host(opts = {}) {
  await cssReady;
  if (!Alpine.version) Alpine.start();
  while (hosts.length) { const old = hosts.pop(); Alpine.destroyTree(old); old.remove(); }
  document.querySelectorAll('.context-menu').forEach((m) => m.remove());
  registerWidgetDirective(Alpine, { i18n, widgets: WIDGETS });
  const notes = [];
  const services = {
    eventBus: opts.eventBus ?? null, stateManager: opts.stateManager ?? null, i18n: { ...i18n, getLanguage: () => opts.lang ?? 'en' }, chartManager: null, instanceId: 'i1', moduleId: 'demo',
    notify: (message, type) => notes.push([message, type]), dialog: opts.dialog ?? null,
  };
  const model = Sheet.fromJSON({ data: { rowCount: 3, columns: opts.data ?? [[1, 2, 3], ['x', 'y', 'z'], [10, 20, 30]] } });
  setHistoryMode(model, 'inverse');
  const observed = [];
  setCommandObserver(model, (name, args, result, inverses) => observed.push([name, inverses]));
  const name = `dgw${Math.random().toString(36).slice(2)}`;
  Alpine.data(name, () => {
    const comp = {
      model,
      cols: opts.columns ?? COLS,
      formulas: opts.formulas ?? {},
      ro: false,
      get grid() {
        return {
          readOnly: this.ro,
          features: {},
          commands: { setCells: 'setCells', pasteBlock: 'pasteBlock' },
          commandArgs: { sheetId: 's1' },
          contextMenu: [],
          ...(opts.config ?? {}),
        };
      },
      get legacy() {
        return { rows: [['1'], ['2']], columns: [{ key: 'a', name: 'A', type: 'numeric', lock: null, format: null }], readOnly: false, contextMenu: [] };
      },
    };
    Object.defineProperty(comp, '_ui', {
      enumerable: false,
      get() {
        return { model: this.model, i18n, dialog: null, notify: services.notify, moduleId: 'demo', vmCommands: {}, component: this, services };
      },
    });
    return comp;
  });
  const root = document.createElement('div');
  root.setAttribute('x-data', name);
  const attrs = opts.attrs ?? 'x-widget-table="model.data" x-widget-columns="cols" x-widget-formulas="formulas" x-widget-rev="model.$tableRev" x-widget-config="grid"';
  root.innerHTML = `<div class="g" style="height:400px;width:700px;display:flex;flex-direction:column" x-widget="datagrid" ${attrs}></div>`;
  document.body.append(root);
  hosts.push(root);
  const ow = console.warn; const seen = []; console.warn = (...a) => seen.push(a.join(' '));
  try {
    Alpine.initTree(root);
    await settle();
  } finally { console.warn = ow; }
  if (seen.length && !opts.warnings) throw new Error(`WARN ${seen.join(' || ')}`);
  calls.length = 0;
  keepViewAt.length = 0;
  return { root, data: Alpine.$data(root), model, notes, observed, warnings: seen, el: root.querySelector('.g') };
}

const td = (root, c, r) => root.querySelector(`td[data-col-idx="${c}"][data-row-idx="${r}"]`);
const center = (node) => {
  const r = node.getBoundingClientRect();
  return { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 };
};
function mouse(target, type, extra = {}) {
  target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, ...center(target), ...extra }));
}
function key(target, k) {
  target.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
}
function clickCell(root, c, r, extra) {
  mouse(td(root, c, r), 'mousedown', extra);
  mouse(td(root, c, r), 'mouseup', extra);
}
const th = (root, c) => root.querySelector(`thead th[data-col-idx="${c}"]`);
/** Right click; returns the ids of the menu entries. */
function menuOf(target) {
  mouse(target, 'contextmenu');
  return [...document.querySelectorAll('.context-menu [data-menu-id]')].map((m) => m.dataset.menuId);
}
const menuItem = (id) => document.querySelector(`.context-menu [data-menu-id="${id}"]`);
/** Copy or cut on the focused grid; returns the clipboard text. */
function clip(type) {
  const dt = new DataTransfer();
  document.activeElement.dispatchEvent(new ClipboardEvent(type, { clipboardData: dt, bubbles: true, cancelable: true }));
  return dt.getData('text/plain');
}
/** Dialog service that records what it shows. */
function dialogRecorder() {
  const shown = [];
  return {
    shown,
    show(opts) {
      const entry = { opts, open: true, titles: [opts.title] };
      shown.push(entry);
      return {
        close() { if (!entry.open) return; entry.open = false; opts.onClose?.(); },
        setTitle(t) { entry.titles.push(t); },
      };
    },
  };
}
/** Zelle anwählen, tippen, Enter. */
async function type(root, c, r, raw) {
  clickCell(root, c, r);
  key(document.activeElement, raw.charAt(0));
  const ed = root.querySelector('.cell-editor');
  assertTrue(ed !== null, 'Editor offen');
  ed.value = raw;
  key(ed, 'Enter');
  await settle();
}

suite('datagrid widget über table()', () => {
  test('zeichnet die TableData; Sperre aus meta im Kopf und an der Zelle', async () => {
    const { root } = await host();
    assertEqual(root.querySelectorAll('.datagrid__table--virtual').length, 1, 'neues Raster');
    assertEqual(td(root, 0, 1).textContent, '2');
    assertEqual(td(root, 1, 2).textContent, 'z');
    assertTrue(td(root, 2, 0).classList.contains('cell-locked--hard'), 'meta.lock → gesperrte Zelle');
    assertTrue(td(root, 2, 0).title.includes('ui.datagrid.lockReason.run-order'), 'meta.reason in der Kurzinfo');
    assertTrue(root.querySelector('th .col-lock-icon') !== null, 'Schloss im Kopf');
  });

  test('Eingabe → setCells mit commandArgs, Model ändert sich, Widget zeichnet nach $tableRev neu', async () => {
    const { root, model, observed } = await host();
    await type(root, 0, 1, '42');
    assertDeepEqual(calls, [['setCells', { sheetId: 's1', columnId: 'a', startRow: 1, values: ['42'] }]]);
    assertEqual(Alpine.raw(model.data).get(0, 1), 42, 'Model geändert');
    assertEqual(td(root, 0, 1).textContent, '42', 'neu gezeichnet');
    assertDeepEqual(observed.at(-1), ['setCells', [{ type: 'setCells', sheetId: 's1', columnId: 'a', startRow: 1, values: ['2'] }]], 'Umkehrung gesammelt');
  });

  test('Einfügen → pasteBlock, Umkehrung mit dem alten Block, neu gezeichnet', async () => {
    const { root, observed } = await host();
    clickCell(root, 0, 1);
    const dt = new DataTransfer();
    dt.setData('text/plain', '7\tp\n8\tq\n');
    document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    await settle();
    assertDeepEqual(calls, [['pasteBlock', { sheetId: 's1', columnId: 'a', startRow: 1, rows: [['7', 'p'], ['8', 'q']] }]]);
    assertDeepEqual([td(root, 0, 1).textContent, td(root, 1, 1).textContent, td(root, 0, 2).textContent, td(root, 1, 2).textContent], ['7', 'p', '8', 'q']);
    assertDeepEqual(observed.at(-1)[1], [{ type: 'pasteBlock', sheetId: 's1', columnId: 'a', startRow: 1, rows: [['2', 'y'], ['3', 'z']] }]);
  });

  test('abgelehntes Kommando: Meldung über notify, Zelle behält den alten Wert', async () => {
    const { root, model, notes } = await host();
    await type(root, 0, 1, 'abc');
    assertEqual(calls.length, 0, 'Kommando lief nicht durch');
    assertEqual(Alpine.raw(model.data).get(0, 1), 2, 'Model unverändert');
    assertEqual(root.querySelector('.cell-editor'), null, 'Editor zu');
    assertEqual(td(root, 0, 1).textContent, '2', 'alter Wert');
    assertEqual(notes.length, 1, 'eine Meldung');
    assertEqual(notes[0][0], 'common.widget.commandRejected');
    assertEqual(notes[0][1], 'error');
  });

  test('gesperrte Zelle: Sperrmeldung über notify, kein Editor', async () => {
    const { root, notes } = await host();
    mouse(td(root, 2, 0), 'dblclick');
    assertEqual(root.querySelector('.cell-editor'), null);
    assertEqual(notes.length, 1);
    assertTrue(notes[0][0].includes('ui.datagrid.lockReason.run-order'), `Meldung: ${notes[0][0]}`);
  });

  test('readOnly-Wechsel legt die Bedienung neu an', async () => {
    const { root, data } = await host();
    data.ro = true;
    await settle();
    assertTrue(root.querySelector('.widget-datagrid').classList.contains('dmike--readonly'));
    mouse(td(root, 0, 0), 'dblclick');
    assertEqual(root.querySelector('.cell-editor'), null, 'kein Editor im Nur-Lesen');
    data.ro = false;
    await settle();
    assertTrue(!root.querySelector('.widget-datagrid').classList.contains('dmike--readonly'));
    mouse(td(root, 0, 0), 'dblclick');
    assertTrue(root.querySelector('.cell-editor') !== null, 'Editor wieder da');
  });

  test('a closed project makes the grid read-only, whatever its config says', async () => {
    let completed = true;
    const listeners = new Set();
    const eventBus = {
      on: (ev, cb) => { if (ev === 'project:status-changed') listeners.add(cb); },
      off: (ev, cb) => { listeners.delete(cb); },
      emit: () => {},
    };
    const { root } = await host({ eventBus, stateManager: { isCompleted: () => completed } });
    mouse(td(root, 0, 0), 'dblclick');
    assertEqual(root.querySelector('.cell-editor'), null);
    completed = false;
    listeners.forEach((cb) => cb());
    await settle();
    mouse(td(root, 0, 0), 'dblclick');
    assertTrue(root.querySelector('.cell-editor') !== null, 'reopened');
  });

  test('Zusatzeintrag im Kontextmenü → config.commands.contextMenu mit { id, columnId, row }', async () => {
    const { root } = await host({ config: {
      commands: { setCells: 'setCells', contextMenu: 'onMenu' },
      contextMenu: [{ id: 'forbid', labelKey: 'forbid' }],
    } });
    const cell = td(root, 1, 2);
    cell.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, ...center(cell) }));
    const item = document.querySelector('.context-menu [data-menu-id="forbid"]');
    assertTrue(item !== null, 'Eintrag da');
    assertEqual(item.textContent.trim(), 'modules.demo.forbid', 'Beschriftung unter modules.<id>');
    item.click();
    await settle();
    assertDeepEqual(calls, [['onMenu', { sheetId: 's1', id: 'forbid', columnId: 'b', row: 2 }]]);
  });

  test('Rolle openInWorksheet: Eckknopf auch nur lesend, Klick → Kommando mit commandArgs', async () => {
    const { root } = await host({ config: { readOnly: true, commands: { openInWorksheet: 'onOpen' } } });
    const btn = root.querySelector('thead th.datagrid__corner .datagrid__open-in-ws-btn');
    assertTrue(btn !== null, 'Knopf in der Ecke');
    assertEqual(root.querySelector('thead th.datagrid__corner .datagrid__export-btn'), null, 'ohne exportAs kein Exportknopf');
    btn.click();
    await settle();
    assertDeepEqual(calls, [['onOpen', { sheetId: 's1' }]]);
  });

  test('ohne Rolle openInWorksheet kein Knopf „In Datensammlung öffnen“', async () => {
    const { root } = await host();
    assertEqual(root.querySelector('thead th.datagrid__corner .datagrid__open-in-ws-btn'), null);
  });

  test('unbekannte Rolle in config.commands: Widget im Fehlerzustand', async () => {
    const { el, warnings } = await host({ warnings: true, config: { commands: { setCell: 'setCells' } } });
    assertTrue(warnings.some((w) => w.includes('setCell')), `Warnung nennt die Rolle: ${warnings.join(' | ')}`);
    assertTrue(el.querySelector('.widget-root--error') !== null, 'Fehlerzustand');
  });

  test('Ansichtszustand: gridView entprellt (300 ms) mit commandArgs', async () => {
    const { root } = await host({ config: { commands: { setCells: 'setCells', gridView: 'keepView' } } });
    const t0 = performance.now();
    clickCell(root, 1, 2);
    await settle();
    // Geprüft wird die Entprellung, nicht die Uhr: mit V8-Coverage brauchten
    // Klick und die vier Zeitgeber-Runden von settle() schon 306 ms, dann ist
    // die Meldung zu Recht da. Ohne Entprellung käme sie nach wenigen ms.
    assertTrue(keepViewAt.every((t) => t - t0 >= 250),
      `nicht sofort: nach ${keepViewAt.map((t) => Math.round(t - t0)).join(', ')} ms`);
    await wait(350);
    await settle();
    assertDeepEqual(calls, [['keepView', {
      sheetId: 's1', colWidths: {},
      selection: { startCol: 1, startRow: 2, endCol: 1, endRow: 2, activeCol: 1, activeRow: 2, extraCols: [] },
    }]]);
  });

  test('Auswahl → datagrid:selection:changed auf dem Bus, mit aktiver Zelle und Formel', async () => {
    const seen = [];
    const eventBus = { emit: (name, payload) => seen.push([name, payload]) };
    const { root } = await host({
      eventBus, formulas: { a: { 1: '=C1[1]*2' } },
      config: { features: { formulas: true }, commands: { setCells: 'setCells', setFormula: 'setCells' } },
    });
    seen.length = 0;
    clickCell(root, 0, 1);
    assertEqual(seen.length, 1, 'sofort, ein Ereignis');
    const [name, p] = seen[0];
    assertEqual(name, 'datagrid:selection:changed');
    assertDeepEqual(p.range, { startCol: 0, startRow: 1, endCol: 0, endRow: 1, activeCol: 0, activeRow: 1, extraCols: [] });
    assertDeepEqual(p.activeCell, { value: 2, formula: '=C1[1]*2' });
    assertEqual(p.acceptsFormulas, true, 'Raster nimmt Formeln an');
    assertEqual(p.moduleId, 'demo');
    assertEqual(p.instanceId, 'i1');
    clickCell(root, 1, 2);
    assertDeepEqual(seen.at(-1)[1].activeCell, { value: 'z', formula: null }, 'Zelle ohne Formel');
  });

  test('Auswahl über mehrere Zellen: keine aktive Zelle; nur lesend nimmt das Raster keine Formeln an', async () => {
    const seen = [];
    const eventBus = { emit: (name, payload) => seen.push([name, payload]) };
    const { root, data } = await host({ eventBus, config: { features: { formulas: true } } });
    data.ro = true;
    await settle();
    seen.length = 0;
    clickCell(root, 0, 0);
    document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', shiftKey: true, bubbles: true, cancelable: true }));
    const last = seen.at(-1)[1];
    assertEqual(seen[0][1].acceptsFormulas, false, 'nur lesend');
    assertEqual(last.activeCell, null, 'Bereich: keine aktive Zelle');
  });

  test('Test-Haken scrollToRow am Wirtselement', async () => {
    const { el } = await host();
    assertEqual(typeof el._datagrid?.scrollToRow, 'function');
  });

  test('flushView meldet eine ausstehende Ansicht sofort, danach nichts mehr', async () => {
    const { root, el } = await host({ config: { commands: { setCells: 'setCells', gridView: 'keepView' } } });
    clickCell(root, 1, 2);
    assertEqual(el._datagrid.flushView(), true, 'eine Ansicht stand aus');
    await settle();
    assertEqual(calls.length, 1, 'sofort gemeldet');
    assertEqual(calls[0][0], 'keepView');
    assertEqual(el._datagrid.flushView(), false, 'nichts mehr ausstehend');
    await wait(350);
    await settle();
    assertEqual(calls.length, 1, 'der Zeitgeber meldet nicht noch einmal');
  });

  test('takeEditorText: bricht die Zellbearbeitung ab und liefert den Text', async () => {
    const { root, el } = await host();
    assertEqual(el._datagrid.takeEditorText(), null, 'ohne Editor: null');
    clickCell(root, 0, 1);
    key(document.activeElement, '=');
    const ed = root.querySelector('.cell-editor');
    assertTrue(ed !== null, 'Editor offen');
    ed.value = '=SUM(C1)';
    assertEqual(el._datagrid.takeEditorText(), '=SUM(C1)');
    await settle();
    assertEqual(root.querySelector('.cell-editor'), null, 'Editor zu');
    assertEqual(calls.length, 0, 'nichts geschrieben');
    assertEqual(td(root, 0, 1).textContent, '2', 'alter Wert');
  });

  test('Altform config.rows wirft: Schema lehnt die Eingabe ab, kein Raster', async () => {
    const { el, warnings } = await host({
      warnings: true,
      attrs: 'x-widget-table="model.data" x-widget-columns="cols" x-widget-formulas="formulas" x-widget-rev="model.$tableRev" x-widget-config="legacy"',
    });
    assertTrue(warnings.some((w) => w.includes('unknown datagrid.config key "rows"')), `Warnung: ${warnings.join(' | ')}`);
    assertTrue(el.querySelector('.widget-root--error') !== null, 'Fehlerzustand');
    assertEqual(el.querySelectorAll('.datagrid__table').length, 0, 'kein Raster');
  });

  test('ohne x-widget-table: datagrid: x-widget-table is required', async () => {
    const { el, warnings } = await host({ warnings: true, attrs: 'x-widget-config="grid"' });
    assertTrue(warnings.some((w) => w.includes('x-widget-table is required')), `Warnung: ${warnings.join(' | ')}`);
    assertTrue(el.querySelector('.widget-root--error') !== null, 'Fehlerzustand');
  });

  test('ohne x-widget-rev: klare Meldung beim Einhängen', async () => {
    const { el, warnings } = await host({ warnings: true, attrs: 'x-widget-table="model.data" x-widget-columns="cols" x-widget-formulas="formulas" x-widget-config="grid"' });
    assertTrue(warnings.some((w) => w.includes('x-widget-rev')), `Warnung: ${warnings.join(' | ')}`);
    assertTrue(el.querySelector('.widget-root--error') !== null, 'Fehlerzustand');
  });

  test('formulaEditor ohne commands.openFormulaEditor: klare Meldung beim Einhängen', async () => {
    const { el, warnings } = await host({ warnings: true, config: { features: { formulaEditor: true } } });
    assertTrue(warnings.some((w) => w.includes('openFormulaEditor')), `Warnung: ${warnings.join(' | ')}`);
    assertTrue(el.querySelector('.widget-root--error') !== null, 'Fehlerzustand');
  });

  test('contextMenu-Einträge ohne commands.contextMenu: klare Meldung beim Einhängen', async () => {
    const { el, warnings } = await host({ warnings: true, config: { contextMenu: [{ id: 'forbid', labelKey: 'forbid' }] } });
    assertTrue(warnings.some((w) => w.includes('commands.contextMenu')), `Warnung: ${warnings.join(' | ')}`);
    assertTrue(el.querySelector('.widget-root--error') !== null, 'Fehlerzustand');
  });
});

const EDIT_ROLES = {
  setCells: 'setCells', pasteBlock: 'pasteBlock', clearRange: 'clearRange',
  sortRows: 'sortRows', renameColumn: 'renameColumn', removeColumn: 'removeColumn',
};

suite('datagrid widget — read-only and hidden', () => {
  const readOnly = (opts = {}) => host({ ...opts, config: { readOnly: true, commands: EDIT_ROLES } });

  test('cut copies but does not clear', async () => {
    const { root, notes } = await readOnly();
    clickCell(root, 0, 0);
    assertEqual(clip('cut'), '1');
    await settle();
    assertDeepEqual(calls, []);
    assertDeepEqual(notes, []);
  });

  test('no header rename editor opens', async () => {
    const editable = await host({ config: { commands: EDIT_ROLES } });
    mouse(th(editable.root, 0), 'dblclick');
    assertTrue(editable.root.querySelector('.col-name-editor') !== null, 'opens while editable');
    const { root } = await readOnly();
    mouse(th(root, 0), 'dblclick');
    assertEqual(root.querySelector('.col-name-editor'), null);
  });

  test('no cell menu; the header menu offers only stats and scan', async () => {
    const { root } = await readOnly({ dialog: dialogRecorder() });
    assertDeepEqual(menuOf(td(root, 0, 0)), []);
    assertDeepEqual(menuOf(th(root, 0)), ['columnStats', 'columnScan']);
  });

  test('arrow keys still move the selection', async () => {
    const { root } = await readOnly();
    clickCell(root, 0, 0);
    key(document.activeElement, 'ArrowDown');
    assertTrue(td(root, 0, 1).classList.contains('cell-active'));
  });

  for (const [prop, value] of [['visibility', 'hidden'], ['display', 'none']]) {
    test(`${prop}: ${value} — keys do not touch the grid`, async () => {
      const { root } = await host({ config: { commands: EDIT_ROLES } });
      clickCell(root, 0, 0);
      const grid = document.activeElement;
      key(grid, 'Delete');
      await settle();
      assertDeepEqual(calls, [['clearRange', { sheetId: 's1', c0: 0, r0: 0, c1: 0, r1: 0 }]], 'visible: Delete works');
      root.style[prop] = value;
      key(grid, 'Delete');
      await settle();
      assertEqual(calls.length, 1, 'hidden: nothing sent');
    });
  }
});

suite('datagrid widget — column dialogs', () => {
  const open = async (id, dialog) => {
    const h = await host({ dialog });
    menuOf(th(h.root, 0));
    menuItem(id).click();
    return h;
  };
  const rename = async (data, name) => {
    data.cols = COLS.map((c, i) => (i === 0 ? { ...c, name } : c));
    await settle();
  };

  test('column stats open one compact dialog', async () => {
    const d = dialogRecorder();
    await open('columnStats', d);
    assertEqual(d.shown.length, 1);
    assertEqual(d.shown[0].opts.size, 'compact');
    assertTrue(d.shown[0].opts.content.querySelector('.column-scan__subtitle') !== null);
  });

  test('the scan title follows the column; a dismissed scan is no longer refreshed', async () => {
    const d = dialogRecorder();
    const { data } = await open('columnScan', d);
    await rename(data, 'Länge');
    assertTrue(d.shown[0].titles.at(-1).includes('Länge'), d.shown[0].titles.join(' | '));
    const n = d.shown[0].titles.length;
    d.shown[0].opts.onClose(); // what the service calls on ✕/Escape
    await rename(data, 'Breite');
    assertEqual(d.shown[0].titles.length, n);
  });

  test('unmounting the grid closes an open scan and stats dialog', async () => {
    const d = dialogRecorder();
    const { root } = await open('columnScan', d);
    menuOf(th(root, 0));
    menuItem('columnStats').click();
    assertDeepEqual(d.shown.map((x) => x.open), [true, true]);
    Alpine.destroyTree(root);
    assertDeepEqual(d.shown.map((x) => x.open), [false, false]);
  });

  test('without a dialog service the menu has neither entry', async () => {
    const { root } = await host({ config: { commands: EDIT_ROLES } });
    const ids = menuOf(th(root, 0));
    assertTrue(ids.includes('sortAsc') && !ids.includes('columnStats') && !ids.includes('columnScan'), ids.join(' '));
  });
});

suite('datagrid widget — locks and sorting', () => {
  test('Delete across a locked column reports the lock and still clears the rest; only locked: nothing sent', async () => {
    const { root, notes } = await host({ config: { commands: EDIT_ROLES } });
    clickCell(root, 1, 0);
    clickCell(root, 2, 0, { shiftKey: true });
    key(document.activeElement, 'Delete');
    await settle();
    assertDeepEqual(calls, [['clearRange', { sheetId: 's1', c0: 1, r0: 0, c1: 2, r1: 0 }]]);
    assertEqual(notes.length, 1);
    clickCell(root, 2, 1);
    key(document.activeElement, 'Delete');
    await settle();
    assertEqual(calls.length, 1);
    assertEqual(notes.length, 2);
  });

  test('a hard-locked column cannot be deleted from the menu, a soft-locked one can', async () => {
    const { root } = await host({
      config: { commands: EDIT_ROLES },
      columns: COLS.map((c, i) => (i === 1 ? { ...c, meta: { lock: 'soft' } } : c)),
    });
    const soft = menuOf(th(root, 1));
    assertTrue(soft.includes('deleteColumn') && !soft.includes('renameColumn'), `soft: ${soft}`);
    const hard = menuOf(th(root, 2));
    assertTrue(!hard.includes('deleteColumn') && !hard.includes('renameColumn'), `hard: ${hard}`);
  });

  test('Shift+click cycles asc, desc, off; the menu direction is absolute', async () => {
    const { root } = await host({ config: { commands: EDIT_ROLES } });
    const directions = () => calls.map(([, a]) => a.direction);
    for (let i = 0; i < 3; i++) mouse(th(root, 0), 'mousedown', { shiftKey: true });
    await settle();
    assertDeepEqual(directions(), ['asc', 'desc'], 'the third click sends nothing');
    for (let i = 0; i < 2; i++) { menuOf(th(root, 0)); menuItem('sortDesc').click(); }
    await settle();
    assertDeepEqual(directions(), ['asc', 'desc', 'desc', 'desc']);
  });
});

suite('datagrid widget — header text and number format', () => {
  test('a column name with markup stays text', async () => {
    window.__xss = 0;
    const { root } = await host({ columns: COLS.map((c, i) => (i === 0 ? { ...c, name: '<img src=x onerror="window.__xss=1">' } : c)) });
    await wait(50);
    assertEqual(root.querySelector('thead img:not([data-icon])'), null);
    assertTrue(th(root, 0).textContent.includes('onerror'), 'literal text');
    assertTrue(!window.__xss, 'handler did not run');
  });

  for (const [lang, dec] of [['de', ','], ['en', '.']]) {
    test(`cell, editor and copy use the decimal separator (${lang}); editor and copy are lossless`, async () => {
      const { root } = await host({ lang, data: [[24.5, -0.000012, 1.23456789e-8], ['x', 'y', 'z'], [1, 2, 3]] });
      assertEqual(td(root, 0, 0).textContent, `24${dec}5`);
      assertEqual(td(root, 0, 2).textContent, `1${dec}23457e-8`);
      clickCell(root, 0, 0);
      clickCell(root, 0, 1, { shiftKey: true });
      assertEqual(clip('copy'), `24${dec}5\n-0${dec}000012`);
      mouse(td(root, 0, 2), 'dblclick');
      assertEqual(root.querySelector('.cell-editor').value, `1${dec}23456789e-8`);
    });
  }
});
