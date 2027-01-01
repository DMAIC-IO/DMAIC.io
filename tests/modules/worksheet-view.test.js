/**
 * Arbeitsblatt: das Viewmodel der Zielform im Browser (viewmodel/viewmodel.js)
 * mit dem echten Template (resources/view.html), den deutschen Texten
 * (resources/i18n/ui.de.json) und dem Widget `datagrid`. Prüft die
 * Verdrahtung: Einhängen, Blatt wechseln, Rückgängig nach `setCells`, ein
 * abgelehntes Viewmodel-Kommando, `worksheet:dataChanged` einmal je Frame und
 * die Fassade nach dem Löschen einer Spalte, auf die ein anderes Modul zeigt.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../test-utils.js';
import Alpine from '../../vendor/alpinejs/csp.js';
import mod from '../../js/modules/worksheet/viewmodel/viewmodel.js';
import { WorksheetModel } from '../../js/modules/worksheet/domain/model.js';
import { readWorksheetModel, readWorksheetStored } from '../../js/modules/worksheet/domain/read.js';
import { createInstances } from '../../js/core/instances.js';
import { sheetCsv } from '../../js/modules/worksheet/io/export.js';
import { ACCEPT, formatForFilename } from '../../js/core/parser/index.js';
import { ensureXLSX } from '../../js/core/export-utils.js';
import { registerFieldDirective } from '../../js/core/field-directive.js';
import { registerCommandDirectives } from '../../js/core/command-directives.js';
import { registerWidgetDirective } from '../../js/core/widget-directive.js';
import { registerFileDropDirective } from '../../js/core/file-drop-directive.js';
import { installWorksheetRevisions } from '../../js/core/source.js';
import { WIDGETS } from '../../js/widgets/registry.js';
import { WIDGET_I18N } from '../widget-i18n.js';
import { NO_SOURCE, deferredSource, registerReader } from '../../js/core/source-reader.js';
import { readColumn } from '../../js/core/source-columns.js';
import { createApiRuntime } from '../../js/core/api/api-runtime.js';
import { API_REGISTRY } from '../../js/core/api/api-registry.generated.js';
import { worksheetWrite, commitWorksheetWrite } from '../../js/core/worksheet-write.js';
import { liveInstances } from '../helpers/live-instances.js';

const ID = 'worksheet';
const WS = 'ws-1';
const TPL_KEY = `js/modules/${ID}/resources/view.html`;
const flush = () => new Promise((r) => setTimeout(r, 0));
const settle = async () => { for (let i = 0; i < 4; i++) await flush(); };
const frame = () => new Promise((r) => requestAnimationFrame(() => r()));
const mounted = [];
let HTML = '';
let UI = null;

/** Deutscher Text eines Schlüssels mit `{name}`-Platzhaltern; sonst der Schlüssel. */
function tr(key, params) {
  const v = key.split('.').reduce((o, k) => (o && typeof o === 'object' ? o[k] : undefined), UI);
  if (typeof v !== 'string') return key;
  return v.replace(/\{(\w+)\}/g, (_, k) => (params && k in params ? String(params[k]) : `{${k}}`));
}

async function prepare() {
  if (!UI) {
    registerFieldDirective(Alpine, { i18n: WIDGET_I18N, widgets: WIDGETS });
    registerWidgetDirective(Alpine, { i18n: WIDGET_I18N, widgets: WIDGETS });
    registerCommandDirectives(Alpine);
    registerFileDropDirective(Alpine);
    if (!Alpine.version) Alpine.start();
    UI = await (await fetch(new URL(`../../js/modules/${ID}/resources/i18n/ui.de.json`, import.meta.url), { cache: 'no-cache' })).json();
    HTML = await (await fetch(new URL(`../../${TPL_KEY}`, import.meta.url), { cache: 'no-cache' })).text();
  }
  let tpl = document.querySelector(`template[data-tpl="${TPL_KEY}"]`);
  if (!tpl) {
    tpl = document.createElement('template');
    tpl.setAttribute('data-tpl', TPL_KEY);
    document.body.append(tpl);
  }
  tpl.innerHTML = HTML;
}

/** Eine Arbeitsmappe mit zwei Blättern; das erste trägt Werte in C1. */
function twoSheets() {
  const m = new WorksheetModel();
  const first = m.sheets[0];
  m.setCells({ sheetId: first.id, columnId: first.columns[0].id, startRow: 0, values: [1, 2, 3] });
  m.addSheet({ name: 'Zweites' });
  m.activeSheetId = first.id;
  return m.toJSON();
}

/**
 * Das Arbeitsblatt einhängen.
 * @param {object|null} stored gespeicherter Stand
 * @param {{ completed?: boolean, form?: Function, workspace?: boolean, instances?: object }} [opts]
 *   `completed`: Projekt abgeschlossen; `form`: Ersatz für `dialog.form`;
 *   `workspace`: Container liegt im Arbeitsbereich (F4); `instances`: the
 *   instance service (`ctx.instances`)
 */
async function mount(stored, opts = {}) {
  await prepare();
  while (mounted.length) {
    const old = mounted.pop();
    await old.mod.destroy();
    old.container.remove();
  }
  const handlers = [];
  const events = [];
  const bus = {
    on: (n, fn) => handlers.push([n, fn]),
    off: (n, fn) => { const i = handlers.findIndex(([a, f]) => a === n && f === fn); if (i >= 0) handlers.splice(i, 1); },
    emit: (n, p) => { events.push([n, p]); for (const [a, f] of [...handlers]) if (a === n) f(p); },
  };
  installWorksheetRevisions(bus);
  const states = { [WS]: stored };
  const phases = { data: [{ instanceId: WS, moduleId: ID, order: 0 }] };
  const notes = [];
  const saves = [];
  const project = { completed: opts.completed === true };
  const stateManager = {
    get: (path) => (path === 'phases' ? phases : path.startsWith('phases.') ? phases[path.slice(7)] : undefined),
    set: () => {},
    getModuleState: (id) => states[id] ?? null,
    setModuleState: (id, s) => { states[id] = s; saves.push(s); },
    getProjectCycle: () => 'dmaic',
    getActiveProjectId: () => 'p1',
    isCompleted: () => project.completed,
  };
  const context = {
    instanceId: WS,
    stateManager,
    i18n: { t: (k) => k, tf: () => tr, getLanguage: () => 'de' },
    eventBus: bus,
    notify: (msg, type) => notes.push([msg, type]),
    dialog: { confirm: async () => true, form: opts.form ?? (async () => false) },
    instances: opts.instances,
    theme: 'light',
    language: 'de',
  };
  const inst = { ...mod };
  const container = document.createElement('div');
  container.style.height = '400px';
  if (opts.workspace) container.classList.add('app-workspace');
  document.body.append(container);
  mounted.push({ mod: inst, container });
  await inst.init(container, context);
  await settle();
  const vm = () => Alpine.$data(container.querySelector('[x-data]'));
  return {
    inst, container, vm, notes, events, stateManager, saves, project, bus,
    $: (s) => container.querySelector(s),
    $$: (s) => [...container.querySelectorAll(s)],
    /** `worksheet:dataChanged` dieser Instanz bisher. */
    changed: () => events.filter(([n, p]) => n === 'worksheet:dataChanged' && p?.instanceId === WS).length,
  };
}

suite('worksheet: Viewmodel der Zielform im Browser', () => {
  test('Einhängen: ein Reiter je Blatt, das aktive markiert, ein Raster', async () => {
    const h = await mount(twoSheets());
    const tabs = h.$$('.sheet-tab');
    assertEqual(tabs.length, 2);
    assertEqual(tabs[0].classList.contains('active'), true, 'erstes Blatt aktiv');
    assertEqual(h.$$('.widget-datagrid').length, 1, 'genau ein Raster');
    assertTrue(h.vm().statusDims.includes('5'), `Statuszeile nennt die Spalten: ${h.vm().statusDims}`);
  });

  // Sichtbild der Altform: Rahmen mit Rundung um das Raster (`dmike-embedded-grid`),
  // Sperrfarben über `.datagrid` und der Exportknopf in der Ecke (Rolle exportAs).
  test('Raster wie die Altform: Rahmen, .datagrid und Exportknopf in der Ecke', async () => {
    const h = await mount(twoSheets());
    const hostEl = h.$$('.worksheet__grid-host')[0];
    assertTrue(hostEl.classList.contains('dmike-embedded-grid'), `Wirt: ${hostEl.className}`);
    assertTrue(h.$$('.widget-datagrid')[0].classList.contains('datagrid'), 'Raster trägt .datagrid');
    assertEqual(h.$$('thead th.datagrid__corner .datagrid__export-btn').length, 1, 'Exportknopf');
  });

  test('Blatt wechseln: switchSheet setzt das aktive Blatt, der Reiter folgt', async () => {
    const h = await mount(twoSheets());
    const second = h.vm().model.sheets[1].id;
    h.vm().switchSheet({ id: second });
    await settle();
    assertEqual(h.vm().model.activeSheetId, second);
    assertTrue(h.$$('.sheet-tab')[1].classList.contains('active'), 'zweiter Reiter aktiv');
    assertEqual(h.$$('.widget-datagrid').length, 1, 'weiter genau ein Raster');
  });

  test('clearing a selection that reaches beyond the sheet reports in the app language', async () => {
    const h = await mount(twoSheets());
    const { model } = h.vm();
    const id = model.activeSheetId;
    h.vm().flushGridView = () => {};
    model.gridView = { ...model.gridView, [id]: { colWidths: {}, selection: { startCol: 0, startRow: 0, endCol: 99, endRow: 0, activeCol: 0, activeRow: 0 } } };
    h.vm().deleteSelection();
    assertDeepEqual(h.notes, [[tr('deleteSelectionFailed'), 'error']]);
    assertTrue(tr('deleteSelectionFailed') !== 'deleteSelectionFailed', 'text exists');
  });

  test('abgelehntes Viewmodel-Kommando: unbekanntes Blatt, nichts gewechselt', async () => {
    const h = await mount(twoSheets());
    const before = h.vm().model.activeSheetId;
    let err = null;
    try { h.vm().switchSheet({ id: 'gibt-es-nicht' }); } catch (e) { err = e; }
    assertTrue(err !== null && /unknown_sheet: gibt-es-nicht/.test(err.message), `Meldung: ${err?.message}`);
    assertEqual(h.vm().model.activeSheetId, before);
  });

  test('Rückgängig nach setCells: der Wert ist wieder leer, Wiederholen möglich', async () => {
    const h = await mount(twoSheets());
    const sheet = h.vm().model.sheets[0];
    const col = sheet.columns[1].id;
    h.vm().model.setCells({ sheetId: sheet.id, columnId: col, startRow: 0, values: [42] });
    await settle();
    assertEqual(sheet.data.columns[1][0], 42);
    assertTrue(h.vm().canUndo, 'Rückgängig möglich');
    h.vm().stepHistory('undo');
    await settle();
    assertEqual(h.vm().model.sheets[0].data.columns[1][0], null);
    assertTrue(h.vm().canRedo, 'Wiederholen möglich');
  });

  test('worksheet:dataChanged einmal je Frame nach drei Kommandos in einem Frame', async () => {
    const h = await mount(twoSheets());
    await frame();
    const before = h.changed();
    const sheet = h.vm().model.sheets[0];
    const col = sheet.columns[2].id;
    for (let r = 0; r < 3; r++) h.vm().model.setCells({ sheetId: sheet.id, columnId: col, startRow: r, values: [r] });
    assertEqual(h.changed(), before, 'noch nichts gesendet');
    await frame();
    await flush();
    assertEqual(h.changed(), before + 1, 'ein Ereignis für drei Kommandos');
    h.vm().switchSheet({ id: h.vm().model.sheets[1].id });
    await frame();
    await flush();
    assertEqual(h.changed(), before + 1, 'Blattwechsel ändert keine Daten');
  });

  test('Spalte gelöscht: columnRef eines anderen Moduls liefert über den Leser null', async () => {
    const h = await mount(twoSheets());
    // Wie readSync an einer eingehängten Instanz: der echte Lese-Haken `vm.read`.
    registerReader(h.stateManager, (id, options) => h.vm().read(options));
    const sheet = h.vm().model.sheets[0];
    const ref = { instanceId: WS, sheetId: sheet.id, columnId: sheet.columns[0].id };
    const src = deferredSource(h.stateManager);
    assertEqual(readColumn(src, ref).values.slice(0, 3).join(), '1,2,3');
    h.vm().model.removeColumn({ sheetId: sheet.id, columnId: ref.columnId });
    await frame();
    await flush();
    assertEqual(readColumn(src, ref), null);
  });

  test('Lese-Haken: vm.read und readDetached liefern die Lesefläche des Arbeitsblatts, readStored den gespeicherten Stand', async () => {
    const stored = twoSheets();
    const h = await mount(stored);
    const sheet = h.vm().model.sheets[0];
    const opts = { sheetId: sheet.id, columns: [sheet.columns[0].id] };
    const live = h.vm().read(opts);
    assertDeepEqual(live, readWorksheetModel(h.vm().model, opts));
    assertEqual(live.columns[0].values.slice(0, 3).join(), '1,2,3');
    const model = mod.loadDetached(stored, { instanceId: 'ws-2', eventBus: null, stateManager: h.stateManager });
    assertDeepEqual(mod.readDetached(model, {}, opts), live);
    assertEqual(mod.readStored, readWorksheetStored);
    assertDeepEqual(mod.readStored(stored, opts), live);
  });

  test('Lese-Haken im Effekt: vm.read legt keine Abhängigkeiten an (Köpfe, Formeln, Zellen)', async () => {
    const h = await mount(twoSheets());
    const vm = h.vm();
    const sheet = vm.model.sheets[0];
    let runs = 0;
    const runner = Alpine.effect(() => { runs += 1; vm.read({ fields: ['sheets', 'columns', 'rows', 'formulas'] }); });
    assertEqual(runs, 1);
    // Direkt am reaktiven Model, ohne Kommando: kein Lesen im Effekt darf davon abhängen.
    sheet.columns[0].name = 'Neu';
    sheet.formulas[sheet.columns[1].id] = { 0: '=1' };
    await flush();
    Alpine.release(runner);
    assertEqual(runs, 1);
  });

  test('instances.readSync ohne Mount: ein Altstand wird migriert gelesen, ein aktueller über readStored', async () => {
    const h = await mount(twoSheets());
    const legacy = {
      sheets: [{ id: 's-alt', name: 'Alt', state: { rowCount: 2, columns: [{ id: 'c-a', name: 'A', type: 'numeric', values: [4, 5] }] } }],
      activeSheetId: 's-alt', sheetCounter: 1,
    };
    const states = { 'ws-alt': legacy, 'ws-neu': twoSheets() };
    const phases = { data: [{ instanceId: 'ws-alt', moduleId: ID, order: 0 }, { instanceId: 'ws-neu', moduleId: ID, order: 1 }] };
    const sm = {
      get: (path) => (path === 'phases' ? phases : path.startsWith('phases.') ? phases[path.slice(7)] : undefined),
      getModuleState: (id) => states[id] ?? null,
      setModuleState: (id, st) => { states[id] = st; },
      isCompleted: () => false,
      getProjectCycle: () => 'dmaic',
    };
    const svc = createInstances({
      stateManager: sm,
      moduleRegistry: { loadModule: async () => mod, getLoaded: () => mod },
      workspace: { getLiveViewmodel: () => null, isPending: () => false },
      eventBus: { emit() {}, on() {}, off() {} },
      createSource: () => NO_SOURCE,
    });
    const alt = svc.readSync('ws-alt', { sheetId: 's-alt', columns: ['c-a'] });
    assertEqual(alt.columns[0].values.join(), '4,5');
    assertEqual(states['ws-alt']._schema?.version, '1.1', 'einmal migriert zurückgeschrieben');
    const neu = svc.readSync('ws-neu', { fields: ['sheets'] });
    assertDeepEqual(neu.sheets.map((s) => s.name), ['Sheet 1', 'Zweites']);
    void h;
  });

  test('gridView: die Auswahl des Rasters steht je Blatt im Model und in der Statuszeile', async () => {
    const h = await mount(twoSheets());
    const sheetId = h.vm().model.activeSheetId;
    const selection = { startCol: 0, startRow: 0, endCol: 1, endRow: 2, activeCol: 0, activeRow: 0 };
    h.vm().gridView({ sheetId, colWidths: { c: 80 }, selection });
    await settle();
    assertEqual(h.vm().model.gridView[sheetId].selection.endRow, 2);
    assertEqual(h.vm().statusSelection, tr('statusSelection', { rows: 3, cols: 2 }));
  });

  // R19(c): die Statuszeile folgt dem Klick sofort, nicht erst nach der
  // entprellten Meldung gridView (300 ms).
  test('Statuszeile zeigt die Auswahl des Rasters sofort, vor gridView', async () => {
    const h = await mount(twoSheets());
    const sheetId = h.vm().model.activeSheetId;
    // Die 300-ms-Entprellung (GRID_VIEW_DELAY in grid-input.js) wird hier
    // festgehalten statt gegen die Uhr gerannt: unter V8-Coverage dauert
    // settle() länger als 300 ms, und der Timer meldete gridView vorab.
    const realSetTimeout = window.setTimeout;
    const held = [];
    window.setTimeout = (fn, ms, ...args) => (ms === 300 ? (held.push(() => fn(...args)), -1) : realSetTimeout(fn, ms, ...args));
    try {
      const cell = h.$('td[data-col-idx="1"][data-row-idx="2"]');
      cell.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
      cell.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 0 }));
      await settle();
    } finally {
      window.setTimeout = realSetTimeout;
    }
    assertEqual(h.vm().model.gridView[sheetId]?.selection ?? null, null, 'gridView noch nicht gemeldet');
    const col = h.vm().model.sheets[0].columns[1].shortName;
    assertEqual(h.vm().statusSelection, `${col}[3]`);
    assertTrue(held.length > 0, 'die Entprellung von gridView war angestoßen');
    held.at(-1)(); // nur der letzte Timer: die früheren hätte clearTimeout verworfen
    await settle();
    assertTrue(!!h.vm().model.gridView[sheetId]?.selection, 'nach der Entprellung ist gridView gemeldet');
    assertEqual(h.vm().statusSelection, `${col}[3]`);
  });

  test('Template: Spalte, Zeilen und Blatt über die Knöpfe, Reiter per Klick', async () => {
    const h = await mount(twoSheets());
    const sheet = h.vm().model.sheets[0];
    const rows = sheet.data.rowCount;
    h.$('[data-action="add-col"]').click();
    await settle();
    assertEqual(h.vm().model.sheets[0].columns.length, 6, 'Spalte angehängt');
    h.$('[data-action="add-rows"]').click();
    await settle();
    assertEqual(h.vm().model.sheets[0].data.rowCount, rows + 10, 'zehn Zeilen');
    h.$('.sheet-tab-add').click();
    await settle();
    assertEqual(h.vm().model.sheets.length, 3, 'Blatt angelegt');
    assertEqual(h.vm().model.sheets[2].name, `${tr('defaultSheetName')} 3`);
    assertEqual(h.vm().model.activeSheetId, h.vm().model.sheets[2].id, 'neues Blatt aktiv');
    h.$$('.sheet-tab')[0].click();
    await settle();
    assertEqual(h.vm().model.activeSheetId, sheet.id, 'Klick auf den Reiter wechselt');
    assertEqual(h.notes.filter(([, type]) => type === 'error').length, 0, `keine Fehler: ${JSON.stringify(h.notes)}`);
  });

  test('frisches Arbeitsblatt: das erste Blatt heißt in der App-Sprache, ohne Verlaufsschritt', async () => {
    const h = await mount(null);
    assertEqual(h.vm().model.sheets[0].name, `${tr('defaultSheetName')} 1`);
    assertEqual(h.vm().canUndo, false);
  });

  test('openFormulaEditor ohne gewählte Zelle wird abgelehnt', async () => {
    const h = await mount(twoSheets());
    let err = null;
    try { h.vm().openFormulaEditor({}); } catch (e) { err = e; }
    assertTrue(err !== null, 'Fehler erwartet');
    assertEqual(err.message, tr('selectCellFirst'));
  });

  // ─── Fix-Runde 1 ─────────────────────────────────────────────

  test('Rückgängig/Wiederholen sind keine API-Aktionen; der Verlaufsschritt liefert false bei leerem Verlauf, sonst true', async () => {
    const h = await mount(twoSheets());
    const { actions } = h.inst.apiEntry;
    assertEqual(Boolean(actions.undo) || Boolean(actions.redo), false, 'kein undo/redo auf der API');
    assertEqual(h.vm().stepHistory('undo'), false, 'leerer Verlauf');
    assertEqual(h.vm().stepHistory('redo'), false, 'nichts zu wiederholen');
    const sheet = h.vm().model.sheets[0];
    h.vm().model.setCells({ sheetId: sheet.id, columnId: sheet.columns[1].id, startRow: 0, values: [42] });
    await settle();
    assertEqual(h.vm().stepHistory('undo'), true);
    await settle();
    assertEqual(h.vm().model.sheets[0].data.columns[1][0], null, 'zurückgenommen');
    assertEqual(h.vm().canUndo, false, 'undo legt selbst keinen Schritt an');
    assertEqual(h.vm().canRedo, true);
    assertEqual(h.vm().stepHistory('redo'), true);
    await settle();
    assertEqual(h.vm().model.sheets[0].data.columns[1][0], 42, 'wiederholt');
    assertEqual(h.vm().canUndo, true);
    assertEqual(h.vm().canRedo, false, 'redo legt selbst keinen Schritt an');
  });

  // Ersatz für „joins an open history group“ der Altform: eine offene
  // Verlaufsgruppe (api-host historyBegin/End um einen Stapel) nimmt eine
  // Zelleingabe und Spaltenschreiben als EINEN Schritt auf.
  test('offene Verlaufsgruppe: Zellwert und neue Spalten sind ein Undo-Schritt', async () => {
    const h = await mount(twoSheets());
    const sheet = h.vm().model.sheets[0];
    const cols = sheet.columns.length;
    h.inst.historyBegin();
    h.vm().model.setCells({ sheetId: sheet.id, columnId: sheet.columns[1].id, startRow: 0, values: [5] });
    h.vm().model.writeColumns({ sheetId: sheet.id, columns: [{ to: 'append', name: 'A', values: [1] }] });
    h.vm().model.writeColumns({ sheetId: sheet.id, columns: [{ to: 'append', name: 'B', values: [2] }] });
    h.inst.historyEnd();
    await settle();
    assertEqual(h.vm().model.sheets[0].columns.length, cols + 2);
    assertEqual(h.vm().stepHistory('undo'), true);
    await settle();
    assertEqual(h.vm().model.sheets[0].columns.length, cols, 'Spalten zurück');
    assertEqual(h.vm().model.sheets[0].data.columns[1][0], null, 'Zellwert zurück');
    assertEqual(h.vm().canUndo, false, 'genau ein Schritt');
  });

  test('Verlaufsschritte ohne Schritt senden kein worksheet:dataChanged, mit Schritt genau eines', async () => {
    const h = await mount(twoSheets());
    await frame();
    await flush();
    const before = h.changed();
    assertEqual(h.vm().stepHistory('undo'), false);
    assertEqual(h.vm().stepHistory('redo'), false);
    await frame();
    await flush();
    assertEqual(h.changed(), before, 'leerer Verlauf: kein Ereignis');
    const sheet = h.vm().model.sheets[0];
    h.vm().model.setCells({ sheetId: sheet.id, columnId: sheet.columns[1].id, startRow: 0, values: [3] });
    await frame();
    await flush();
    const afterSet = h.changed();
    assertEqual(h.vm().stepHistory('undo'), true);
    await frame();
    await flush();
    assertEqual(h.changed(), afterSet + 1, 'Rückgängig meldet über die Umkehr-Kommandos');
  });

  test('undo im abgeschlossenen Projekt: false, nichts geändert', async () => {
    const h = await mount(twoSheets());
    const sheet = h.vm().model.sheets[0];
    h.vm().model.setCells({ sheetId: sheet.id, columnId: sheet.columns[1].id, startRow: 0, values: [7] });
    await settle();
    h.project.completed = true;
    assertEqual(h.vm().stepHistory('undo'), false);
    assertEqual(h.vm().model.sheets[0].data.columns[1][0], 7);
  });

  test('Knöpfe Rückgängig/Wiederholen der Werkzeugleiste gehen einen Schritt im Verlauf', async () => {
    const h = await mount(twoSheets());
    const sheet = h.vm().model.sheets[0];
    h.vm().model.setCells({ sheetId: sheet.id, columnId: sheet.columns[1].id, startRow: 0, values: [5] });
    await settle();
    h.$('[data-action="undo"]').click();
    await settle();
    assertEqual(h.vm().model.sheets[0].data.columns[1][0], null);
    h.$('[data-action="redo"]').click();
    await settle();
    assertEqual(h.vm().model.sheets[0].data.columns[1][0], 5);
  });

  test('Verlauf und Export erscheinen nicht doppelt in der Leiste des Arbeitsbereichs', async () => {
    const h = await mount(twoSheets());
    const actions = h.inst.getActions();
    assertTrue(actions.some((a) => a.history === 'undo'), 'Strg+Z des Arbeitsbereichs findet den Verlauf');
    assertTrue(actions.every((a) => a.hidden === true), `alle Kern-Aktionen verborgen: ${JSON.stringify(actions.map((a) => a.title))}`);
  });

  test('F4 bei offenem Zelleneditor: Bearbeitung abgebrochen, Text im Formel-Editor', async () => {
    let seen = null;
    const h = await mount(twoSheets(), {
      workspace: true,
      form: async () => { seen = { text: h.vm().state.formulaText, target: { ...h.vm().state.formulaTarget } }; return false; },
    });
    const sheet = h.vm().model.sheets[0];
    const cell = h.$('td[data-col-idx="1"][data-row-idx="2"]');
    cell.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
    cell.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 0 }));
    document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: '=', bubbles: true, cancelable: true }));
    const ed = h.$('.cell-editor');
    assertTrue(ed !== null, 'Zelleneditor offen');
    ed.value = '=1+1';
    ed.dispatchEvent(new KeyboardEvent('keydown', { key: 'F4', bubbles: true, cancelable: true }));
    await settle();
    assertEqual(h.$('.cell-editor'), null, 'Zelleneditor zu');
    assertTrue(seen !== null, 'Formel-Editor geöffnet');
    assertEqual(seen.text, '=1+1', 'Text übernommen');
    assertEqual(seen.target.columnId, sheet.columns[1].id);
    assertEqual(seen.target.row, 2);
    assertEqual(h.vm().model.sheets[0].data.columns[1][2], null, 'nichts geschrieben');
  });

  test('Formel-Editor auf einer gesperrten Spalte: meldet den Grund und bleibt offen, nichts geschrieben', async () => {
    const h = await mount(twoSheets());
    const sheet = h.vm().model.sheets[0];
    h.vm().model.setColumnMeta({ sheetId: sheet.id, columnId: sheet.columns[1].id, meta: { lock: 'hard' } });
    h.vm().state.formulaTarget = { sheetId: sheet.id, columnId: sheet.columns[1].id, row: 0 };
    h.vm().state.formulaText = '=1+1';
    assertEqual(h.vm().applyFormula(), false, 'Dialog bleibt offen');
    assertDeepEqual(h.notes, [['ui.datagrid.lockHardTitle', 'warning']]);
    assertEqual(h.vm().model.sheets[0].data.columns[1][0], null);
  });

  test('Formel-Editor: abgelehnte Formel meldet übersetzt und bleibt offen', async () => {
    const h = await mount(twoSheets());
    const sheet = h.vm().model.sheets[0];
    h.vm().state.formulaTarget = { sheetId: sheet.id, columnId: sheet.columns[1].id, row: 99999 };
    h.vm().state.formulaText = '=1+1';
    assertEqual(h.vm().applyFormula(), false, 'Dialog bleibt offen');
    assertDeepEqual(h.notes, [[tr('formulaFailed'), 'error']]);
  });

  test('abgeschlossenes Projekt: Raster nur lesend, kein Umbenennen beim Einhängen, kein Speichern', async () => {
    const h = await mount(null, { completed: true });
    assertEqual(h.vm().gridConfig.readOnly, true);
    assertEqual(h.vm().model.sheets[0].name, 'Sheet 1', 'nicht umbenannt');
    assertEqual(h.saves.length, 0, 'nichts gespeichert');
  });

  test('offenes Projekt: Raster bearbeitbar', async () => {
    const h = await mount(twoSheets());
    assertEqual(h.vm().gridConfig.readOnly, false);
  });

  test('Einhängen ohne gespeicherten Stand: sofort gespeichert, einmal worksheet:dataChanged', async () => {
    const h = await mount(null);
    assertEqual(h.saves.length >= 1, true, 'sofort gespeichert');
    assertEqual(h.saves[0].sheets[0].name, `${tr('defaultSheetName')} 1`, 'mit dem Namen in der App-Sprache');
    await frame();
    await flush();
    assertEqual(h.changed(), 1, 'ein Ereignis');
  });

  test('Einhängen eines Altstands: migriert sofort gespeichert, einmal worksheet:dataChanged', async () => {
    const legacy = await (await fetch(new URL('./worksheet/fixtures/fresh-two-sheets.json', import.meta.url))).json();
    const h = await mount(legacy);
    assertEqual(h.saves.length >= 1, true, 'sofort gespeichert');
    assertEqual(h.saves[0]._schema?.version, '1.1', 'in der Zielform');
    await frame();
    await flush();
    assertEqual(h.changed(), 1, 'ein Ereignis');
  });

  test('Einhängen eines aktuellen Stands: nichts gespeichert, kein Ereignis', async () => {
    const h = await mount(twoSheets());
    await frame();
    await flush();
    assertEqual(h.saves.length, 0);
    assertEqual(h.changed(), 0);
  });

  test('confirmRoles: alle Rollen ein Schritt im Verlauf', async () => {
    const h = await mount(twoSheets());
    const sheet = h.vm().model.sheets[0];
    const [a, b] = sheet.columns;
    const roles0 = [a.role, b.role];
    h.vm().confirmRoles({ sheetId: sheet.id, roles: [{ columnId: a.id, role: 'categorical' }, { columnId: b.id, role: 'ordinal' }] });
    await settle();
    assertDeepEqual(h.vm().model.sheets[0].columns.slice(0, 2).map((c) => c.role), ['categorical', 'ordinal']);
    assertEqual(h.vm().stepHistory('undo'), true);
    await settle();
    assertDeepEqual(h.vm().model.sheets[0].columns.slice(0, 2).map((c) => c.role), roles0, 'ein Rückgängig nimmt beide zurück');
    assertEqual(h.vm().canUndo, false);
  });

  test('confirmRoles: eine unpassende Rolle bleibt, mit Warnung in der Konsole', async () => {
    const h = await mount(twoSheets());
    const sheet = h.vm().model.sheets[0];
    const role0 = sheet.columns[0].role;
    const warned = [];
    const ow = console.warn;
    console.warn = (...args) => warned.push(args.join(' '));
    try {
      h.vm().confirmRoles({ sheetId: sheet.id, roles: [{ columnId: sheet.columns[0].id, role: 'gibt-es-nicht' }] });
    } finally { console.warn = ow; }
    assertEqual(h.vm().model.sheets[0].columns[0].role, role0);
    assertTrue(warned.some((w) => w.includes('setColumnRole')), `Warnung: ${warned.join(' | ')}`);
  });

  // Nur-Lesen folgt dem Projektstatus ohne Neuladen (Ereignis project:status-changed).
  test('Projektabschluss und Wiederöffnen schalten das Raster um', async () => {
    const h = await mount(twoSheets());
    const slot = () => h.$('.widget-datagrid');
    assertEqual(slot().classList.contains('dmike--readonly'), false, 'anfangs beschreibbar');
    h.project.completed = true;
    h.bus.emit('project:status-changed', { projectId: 'p1', status: 'completed' });
    await settle();
    assertEqual(slot().classList.contains('dmike--readonly'), true, 'abgeschlossen: nur lesen');
    h.project.completed = false;
    h.bus.emit('project:status-changed', { projectId: 'p1', status: 'active' });
    await settle();
    assertEqual(slot().classList.contains('dmike--readonly'), false, 'wieder offen');
  });

  // Der Eckknopf meldet `exportAs` über das Widget, das `commandArgs`
  // (sheetId) mitgibt: das Kommando muss sie annehmen.
  test('Eckknopf: CSV über das Menü des Rasters lädt data.csv, ohne Fehlermeldung', async () => {
    const h = await mount(twoSheets());
    const names = [];
    const { createObjectURL } = URL;
    const { click } = HTMLAnchorElement.prototype;
    URL.createObjectURL = () => 'blob:test';
    HTMLAnchorElement.prototype.click = function stubClick() { names.push(this.download); };
    try {
      /** @type {HTMLElement} */ (h.$('thead .datagrid__export-btn')).click();
      /** @type {HTMLElement} */ (document.querySelector('.context-menu [data-menu-id="export-csv"]')).click();
      await settle();
    } finally {
      URL.createObjectURL = createObjectURL;
      HTMLAnchorElement.prototype.click = click;
    }
    assertDeepEqual(names, ['data.csv']);
    assertEqual(h.notes.length, 0, `Meldungen: ${JSON.stringify(h.notes)}`);
  });

  test('exportAs mit fremdem Blatt: abgelehnt, nur das aktive Blatt wird exportiert', async () => {
    const h = await mount(twoSheets());
    let err = null;
    try { h.vm().exportAs({ format: 'csv', sheetId: h.vm().model.sheets[1].id }); } catch (e) { err = e; }
    assertTrue(err !== null && /active sheet/.test(err.message), `Meldung: ${err?.message}`);
  });

  test('exportAs csv: Datei data.csv mit BOM und dem Text der Altform, keine Meldung', async () => {
    const h = await mount(twoSheets());
    const blobs = [];
    const names = [];
    const { createObjectURL } = URL;
    const { click } = HTMLAnchorElement.prototype;
    URL.createObjectURL = (b) => { blobs.push(b); return 'blob:test'; };
    HTMLAnchorElement.prototype.click = function stubClick() { names.push(this.download); };
    try {
      h.vm().exportAs({ format: 'csv' });
      await settle();
    } finally {
      URL.createObjectURL = createObjectURL;
      HTMLAnchorElement.prototype.click = click;
    }
    assertDeepEqual(names, ['data.csv']);
    // Blob.text() schluckte das BOM: roh dekodieren.
    const text = new TextDecoder('utf-8', { ignoreBOM: true }).decode(await blobs[0].arrayBuffer());
    const sheet = h.vm().model.sheets[0];
    assertEqual(text, `\ufeff${sheetCsv(sheet, 'de')}`);
    assertTrue(text.startsWith('\ufeffsep=;\r\nC1;'), 'Form der Altform');
    assertEqual(h.notes.length, 0, 'kein Erfolgs-Toast');
  });

  test('importFile: CSV ersetzt das Blatt (ein Schritt), eine fremde Endung meldet sich ab', async () => {
    const h = await mount(twoSheets());
    assertEqual(h.$('[x-file-drop]').getAttribute('data-file-drop-accept'), ACCEPT, 'the formats of the data import');
    await h.vm().importFile(new File(['x'], 'mappe.xyz'));
    assertDeepEqual(h.notes.at(-1), [tr('importUnsupported', { ext: 'xyz' }), 'error']);
    await h.vm().importFile(new File(['A;B\n1;2\n3;4\n'], 'daten.csv'));
    await settle();
    const sheet = h.vm().model.sheets[0];
    assertEqual(sheet.columns[0].name, 'A');
    assertEqual(sheet.data.columns[1][1], 4);
    assertEqual(h.notes.at(-1)[1], 'success');
    assertEqual(h.vm().stepHistory('undo'), true);
    await settle();
    assertEqual(h.vm().model.sheets[0].data.columns[0].slice(0, 3).join(), '1,2,3', 'ein Rückgängig stellt das Blatt wieder her');
  });

  /** @param {Record<string, any[][]>} sheets rows per sheet name @returns {Promise<File>} an Excel file */
  async function excelFile(sheets) {
    const XLSX = await ensureXLSX();
    const book = XLSX.utils.book_new();
    for (const [name, rows] of Object.entries(sheets)) XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), name);
    return new File([XLSX.write(book, { type: 'array', bookType: 'xlsx' })], 'mappe.xlsx');
  }

  /** Reads a file here: the import worker exists only in the bundled app. */
  const inline = {
    parse: async (file, _format, opts) => formatForFilename(file.name).parse(await file.arrayBuffer(), { ...opts, filename: file.name }),
  };

  /** A stand-in for `dialog.form` that picks a sheet. @param {{ pick?: string, confirm: boolean }} answer */
  function sheetForm({ pick, confirm }) {
    const seen = [];
    const form = async ({ title, content }) => {
      const select = content.querySelector('select');
      seen.push({ title, labels: [...select.options].map((o) => o.textContent) });
      if (pick !== undefined) {
        select.value = pick;
        select.dispatchEvent(new Event('change', { bubbles: true }));
      }
      return confirm;
    };
    return { form, seen };
  }

  test('importFile: an Excel file with one sheet of data goes into the active sheet without a question', async () => {
    const { form, seen } = sheetForm({ confirm: true });
    const h = await mount(twoSheets(), { form });
    await h.vm().importFile(await excelFile({ Leer: [['Nur Kopf']], Daten: [['A', null], [1, 'x'], [2, 'y']] }), inline);
    await settle();
    assertEqual(seen.length, 0);
    const sheet = h.vm().model.sheets[0];
    assertDeepEqual(sheet.columns.map((c) => [c.name, c.type]), [['A', 'numeric'], ['', 'text']]);
    assertDeepEqual(sheet.data.columns[0].slice(), [1, 2]);
    assertDeepEqual(h.notes.at(-1), [tr('importDone', { name: 'mappe.xlsx', cols: 2, rows: 2 }), 'success']);
    assertEqual(h.vm().model.sheets.length, 2, 'no new sheet');
  });

  test('importFile: with several sheets it asks for one; cancelled nothing is written', async () => {
    const file = await excelFile({ Messung: [['A'], [1], [2]], Lager: [['B', 'C'], [3, 4]] });
    const { form, seen } = sheetForm({ pick: '1', confirm: true });
    const h = await mount(twoSheets(), { form });
    await h.vm().importFile(file, inline);
    await settle();
    assertDeepEqual(seen, [{
      title: tr('importSheetTitle'),
      labels: [tr('importSheetOption', { name: 'Messung', cols: 1, rows: 2 }), tr('importSheetOption', { name: 'Lager', cols: 2, rows: 1 })],
    }]);
    assertDeepEqual(h.vm().model.sheets[0].columns.map((c) => c.name), ['B', 'C']);

    const cancelled = await mount(twoSheets(), { form: sheetForm({ confirm: false }).form });
    const before = JSON.stringify(cancelled.vm().model.toJSON());
    await cancelled.vm().importFile(file, inline);
    await settle();
    assertEqual(JSON.stringify(cancelled.vm().model.toJSON()), before);
    assertEqual(cancelled.notes.length, 0);
  });

  test('importFile: a file without data says so and leaves the sheet alone', async () => {
    const h = await mount(twoSheets());
    const before = JSON.stringify(h.vm().model.toJSON());
    for (const file of [new File([''], 'leer.csv'), new File([''], 'leer.json'), await excelFile({ Leer: [['Nur Kopf']] })]) {
      await h.vm().importFile(file, inline);
      assertDeepEqual(h.notes.at(-1), [tr('importEmpty'), 'error'], file.name);
    }
    await h.vm().importFile(new File(['{kaputt'], 'kaputt.json'), inline);
    assertDeepEqual(h.notes.at(-1), [tr('importFailed'), 'error']);
    assertEqual(JSON.stringify(h.vm().model.toJSON()), before);
  });

  /** Seven numbers and a text without a number: a numeric column that drops the text. */
  const WITH_TEXT = ['1', '2', '3', '4', '5', '6', '7', 'n/a'];

  /**
   * A stand-in for `dialog.form` that answers the question about dropped texts.
   * @param {{ asText?: boolean, confirm: boolean }} answer
   */
  function lossForm({ asText = false, confirm }) {
    const seen = [];
    const form = async ({ content, confirmLabel }) => {
      seen.push({ confirmLabel, rows: [...content.querySelectorAll('.worksheet-loss__row')].map((r) => r.textContent) });
      if (asText) {
        const box = content.querySelector('.worksheet-loss__row input');
        box.checked = true;
        box.dispatchEvent(new Event('change', { bubbles: true }));
      }
      return confirm;
    };
    return { form, seen };
  }

  const csvFile = () => new File([`Wert\n${WITH_TEXT.join('\n')}\n`], 'daten.csv');

  test('importFile: asks before a text is dropped and names the number afterwards', async () => {
    const { form, seen } = lossForm({ confirm: true });
    const h = await mount(twoSheets(), { form });
    await h.vm().importFile(csvFile());
    await settle();
    assertEqual(seen.length, 1);
    assertEqual(seen[0].confirmLabel, tr('lossImport'));
    assertEqual(seen[0].rows.length, 1);
    assertTrue(seen[0].rows[0].includes(tr('lossText', { text: 'n/a', n: 1 })), seen[0].rows[0]);
    assertEqual(h.vm().model.sheets[0].columns[0].type, 'numeric');
    assertDeepEqual(h.notes.at(-1), [tr('importDoneWithLoss', { name: 'daten.csv', cols: 1, rows: 8, lost: 1, changed: 0 }), 'warning']);
  });

  /** A file with a record that is no row. */
  const jsonFile = () => new File(['[{"a":1},5,{"a":2}]'], 'daten.json');

  test('importFile: asks when the file holds more than the sheet takes, and names it afterwards', async () => {
    const named = tr('skippedRecords', { n: 1, list: '2' });
    const seen = [];
    const form = async ({ title, content }) => {
      seen.push([title, [...content.querySelectorAll('.worksheet-loss__skipped li')].map((li) => li.textContent)]);
      return true;
    };
    const h = await mount(twoSheets(), { form });
    await h.vm().importFile(jsonFile(), inline);
    await settle();
    assertDeepEqual(seen, [[tr('skippedTitle'), [named]]]);
    assertDeepEqual(h.notes.at(-1), [`${tr('importDone', { name: 'daten.json', cols: 1, rows: 3 })}. ${named}`, 'warning']);

    const cancelled = await mount(twoSheets(), { form: async () => false });
    const before = JSON.stringify(cancelled.vm().model.toJSON());
    await cancelled.vm().importFile(jsonFile(), inline);
    await settle();
    assertEqual(JSON.stringify(cancelled.vm().model.toJSON()), before);
  });

  test('importFile: a sheet of skipped columns only is refused with their names', async () => {
    const h = await mount(twoSheets());
    const before = JSON.stringify(h.vm().model.toJSON());
    const parse = async () => ({ sheets: [{ name: 'S', rowCount: 0, columns: [], skipped: { columns: ['Datum'] } }] });
    await h.vm().importFile(new File(['x'], 'daten.mpx'), { parse });
    assertDeepEqual(h.notes.at(-1), [`${tr('importEmpty')} ${tr('skippedColumns', { n: 1, list: 'Datum' })}`, 'error']);
    assertEqual(JSON.stringify(h.vm().model.toJSON()), before);
  });

  test('importFile: taken as text nothing is dropped; cancelled nothing is written', async () => {
    const asText = await mount(twoSheets(), { form: lossForm({ asText: true, confirm: true }).form });
    await asText.vm().importFile(csvFile());
    await settle();
    assertDeepEqual(asText.vm().model.sheets[0].data.columns[0].slice(), WITH_TEXT);
    assertEqual(asText.notes.at(-1)[1], 'success');

    const cancelled = await mount(twoSheets(), { form: lossForm({ confirm: false }).form });
    const before = JSON.stringify(cancelled.vm().model.toJSON());
    await cancelled.vm().importFile(csvFile());
    await settle();
    assertEqual(JSON.stringify(cancelled.vm().model.toJSON()), before);
    assertEqual(cancelled.notes.length, 0);
  });

  test('pasteClipboard: writes at once without a loss, else asks; one step to undo', async () => {
    const { form, seen } = lossForm({ asText: true, confirm: true });
    const h = await mount(twoSheets(), { form });
    const sheet = () => h.vm().model.sheets[0];
    const paste = (cells) => h.vm().pasteClipboard({ sheetId: sheet().id, columnId: sheet().columns[1].id, startRow: 0, rows: cells.map((v) => [v]) });
    paste(['4', '5']);
    assertDeepEqual(sheet().data.columns[1].slice(0, 2), [4, 5]);
    assertEqual(seen.length, 0);
    paste(WITH_TEXT);
    await settle();
    await frame();
    await settle();
    assertEqual(seen.length, 1);
    assertEqual(seen[0].confirmLabel, tr('lossPaste'));
    assertDeepEqual(sheet().data.columns[1].slice(0, WITH_TEXT.length), WITH_TEXT);
    assertEqual(h.vm().stepHistory('undo'), true);
    await settle();
    assertDeepEqual(sheet().data.columns[1].slice(0, 2), [4, 5]);
  });

  test('a second paste or import while the question is open is rejected and leaves the first alone', async () => {
    const answers = [];
    const form = () => new Promise((resolve) => { answers.push(resolve); });
    const h = await mount(twoSheets(), { form });
    const sheet = () => h.vm().model.sheets[0];
    const paste = (cells) => h.vm().pasteClipboard({ sheetId: sheet().id, columnId: sheet().columns[1].id, startRow: 0, rows: cells.map((v) => [v]) });
    const before = JSON.stringify(h.vm().model.toJSON());
    paste(WITH_TEXT);
    let err = null;
    // At once, before the dialog has opened, as a stack of an agent does.
    try { paste(['1', '2', '3', '4', '5', '6', 'other']); } catch (e) { err = e; }
    await settle();
    await frame();
    await settle();
    assertEqual(answers.length, 1, 'one question');
    assertTrue(err !== null && err.message.includes('pasteBlock'), `reason: ${err?.message}`);
    assertTrue(h.vm().state.lossDraft[0].lost.includes('n/a'), h.vm().state.lossDraft[0].lost);

    await h.vm().importFile(csvFile());
    assertEqual(answers.length, 1, 'still one question');
    assertDeepEqual(h.notes.at(-1), [tr('questionOpen'), 'error']);
    assertTrue(tr('questionOpen') !== 'questionOpen', 'text exists');
    assertEqual(JSON.stringify(h.vm().model.toJSON()), before, 'nothing written');

    answers[0](true);
    await settle();
    assertDeepEqual(sheet().data.columns[1].slice(0, 8), [1, 2, 3, 4, 5, 6, 7, null], 'the first block');
    paste(WITH_TEXT);
    await settle();
    await frame();
    await settle();
    assertEqual(answers.length, 2, 'asks again afterwards');
    answers[1](false);
    await settle();
  });

  // Das Raster meldet die Auswahl entprellt (300 ms). Ein Knopf der Werkzeugleiste
  // direkt nach dem Klick in eine Zelle las sonst die ALTE Auswahl: „Löschen“
  // leerte die vorher gewählte Zelle, der Formel-Editor öffnete dort.
  test('Werkzeugleiste direkt nach einem Zellklick: Löschen trifft die neue Auswahl', async () => {
    const h = await mount(twoSheets());
    const click = (c, r) => {
      const cell = h.$(`td[data-col-idx="${c}"][data-row-idx="${r}"]`);
      cell.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
      cell.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 0 }));
    };
    click(0, 0);
    await new Promise((r) => setTimeout(r, 400)); // die erste Auswahl ist gemeldet
    click(0, 2);
    h.$('[data-action="delete"]').click();
    await settle();
    assertDeepEqual(h.vm().model.sheets[0].data.columns[0].slice(0, 3), [1, 2, null], 'neue Zelle geleert, alte unberührt');
  });

  test('Werkzeugleiste direkt nach einem Zellklick: der Formel-Editor öffnet an der neuen Zelle', async () => {
    let seen = null;
    const h = await mount(twoSheets(), {
      form: async () => { seen = { ...h.vm().state.formulaTarget }; return false; },
    });
    const click = (c, r) => {
      const cell = h.$(`td[data-col-idx="${c}"][data-row-idx="${r}"]`);
      cell.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
      cell.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 0 }));
    };
    click(0, 0);
    await new Promise((r) => setTimeout(r, 400));
    click(1, 2);
    h.$('[data-action="formula-editor"]').click();
    await settle();
    assertTrue(seen !== null, 'Formel-Editor geöffnet');
    assertEqual(seen.columnId, h.vm().model.sheets[0].columns[1].id);
    assertEqual(seen.row, 2);
  });

  // Altfall „settle legt eine offene Zelleingabe ab“: api-host `settle` ruft
  // `flushPendingWork` vor dem ersten Schreibzugriff eines API-Stapels.
  test('flushPendingWork legt eine offene Zelleingabe ab (settle vor einem API-Stapel)', async () => {
    const h = await mount(twoSheets());
    const cell = h.$('td[data-col-idx="1"][data-row-idx="2"]');
    cell.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
    cell.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 0 }));
    document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: '7', bubbles: true, cancelable: true }));
    const ed = h.$('.cell-editor');
    assertTrue(ed !== null, 'Zelleneditor offen');
    ed.value = '77';
    h.vm().flushPendingWork();
    await settle();
    assertEqual(h.vm().model.sheets[0].data.columns[1][2], 77, 'Eingabe im Model');
    assertEqual(h.$('.cell-editor'), null, 'Editor zu');
  });

  test('Rollenbestätigung offen, Modul abgebaut: der Dialog wird abgebrochen', async () => {
    let opened = 0;
    let cancelled = 0;
    const h = await mount(twoSheets(), {
      form: (o) => new Promise((resolve) => {
        opened += 1;
        o.onMount?.(document.createElement('div'), {
          cancel: () => { cancelled += 1; resolve(false); },
          confirm: () => resolve(true),
        });
      }),
    });
    const sheetId = h.vm().model.activeSheetId;
    h.vm().gridView({ sheetId, colWidths: {}, selection: { startCol: 0, startRow: 0, endCol: 0, endRow: 2, activeCol: 0, activeRow: 0 } });
    await settle();
    h.vm().suggestChart({});
    await settle();
    assertEqual(opened, 1, 'Rollenbestätigung offen');
    await h.inst.destroy();
    mounted.length = 0;
    h.container.remove();
    assertEqual(cancelled, 1, 'beim Abbau abgebrochen');
  });

  // Directed access to another module only via ctx.instances: the columns
  // reach an existing chart-suggestion instance as one stack, never as a
  // directed event and never by writing its stored state.
  test('suggestChart hands the columns to an existing chart-suggestion as one ctx.instances stack', async () => {
    const stacks = [];
    const instances = {
      list: ({ modules }) => [
        { instanceId: WS, moduleId: ID, phase: 'data' },
        { instanceId: 'cs-other', moduleId: 'chart-suggestion', phase: 'analyze' },
        { instanceId: 'cs-1', moduleId: 'chart-suggestion', phase: 'data' },
      ].filter((i) => modules.includes(i.moduleId)),
      interact: async (stack, opts) => { stacks.push({ stack, opts }); return { ok: true, results: [{ ok: true, result: {} }] }; },
    };
    const h = await mount(twoSheets(), {
      instances,
      form: async (o) => { o.onConfirm?.(); return true; },
    });
    const sheet = h.vm().model.sheets[0];
    h.vm().gridView({ sheetId: sheet.id, colWidths: {}, selection: { startCol: 0, startRow: 0, endCol: 0, endRow: 2, activeCol: 0, activeRow: 0 } });
    await settle();
    const before = h.stateManager.getModuleState('cs-1');
    h.vm().suggestChart({});
    await settle();
    assertEqual(stacks.length, 1, 'one stack');
    assertDeepEqual(stacks[0].stack, [
      { op: 'instance.set', module: 'chart-suggestion', instance: 'cs-1', values: { columns: [{ instanceId: WS, sheetId: sheet.id, columnId: sheet.columns[0].id }] } },
    ]);
    assertDeepEqual(stacks[0].opts, { quiet: true });
    assertDeepEqual(h.events.filter(([n]) => n === 'module:activated').map(([, e]) => e), [{ instanceId: 'cs-1' }], 'shown afterwards');
    assertEqual(h.events.filter(([n]) => n.startsWith('chart-suggestion:')).length, 0, 'no directed event');
    assertEqual(h.stateManager.getModuleState('cs-1'), before, 'target state not written directly');
    assertEqual(h.notes.filter(([, type]) => type === 'error').length, 0, 'no error message');
  });

  for (const [name, refused, shown] of [['adds a new chart-suggestion and shows it', false, ['cs-new']], ['a refused hand-over stays here and says so', true, []]]) {
    test(`suggestChart: ${name}`, async () => {
      const stacks = [];
      const instances = {
        list: () => [],
        interact: async (stack) => {
          stacks.push(stack);
          return refused ? { ok: false, results: [], rolledBack: true } : { ok: true, results: [{ ok: true, result: { instanceId: 'cs-new' } }, { ok: true, result: {} }] };
        },
      };
      const h = await mount(twoSheets(), { instances, form: async (o) => { o.onConfirm?.(); return true; } });
      const sheet = h.vm().model.sheets[0];
      h.vm().gridView({ sheetId: sheet.id, colWidths: {}, selection: { startCol: 0, startRow: 0, endCol: 0, endRow: 2, activeCol: 0, activeRow: 0 } });
      await settle();
      h.vm().suggestChart({});
      await settle();
      assertDeepEqual(stacks[0].map((a) => [a.op, a.module, a.phase ?? null]), [['module.add', 'chart-suggestion', 'data'], ['instance.set', 'chart-suggestion', null]]);
      assertDeepEqual(h.events.filter(([n]) => n === 'module:activated').map(([, e]) => e.instanceId), shown);
      assertEqual(h.notes.filter(([, type]) => type === 'error').length, refused ? 1 : 0, JSON.stringify(h.notes));
    });
  }

  test('destroy: eine noch nicht gemeldete Auswahl des Rasters landet im gespeicherten Stand', async () => {
    const h = await mount(twoSheets());
    const cell = h.$('td[data-col-idx="2"][data-row-idx="3"]');
    cell.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
    cell.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 0 }));
    const sheetId = h.vm().model.activeSheetId;
    await h.inst.destroy();
    mounted.length = 0;
    h.container.remove();
    const saved = h.saves.at(-1);
    assertEqual(saved?.gridView?.[sheetId]?.selection?.activeRow, 3, 'Auswahl gespeichert');
  });

  // core/worksheet-write `newSheet` gegen das eingehängte Arbeitsblatt: der
  // Stapel läuft über die echte API (Modulweg, wie
  // `ctx.instances.interact`); der Host reicht die Verlaufsgruppe an die
  // Instanz durch wie api-host.
  test('worksheet-write newSheet: neues Blatt mit genau den Spalten, ein Undo nimmt alles zurück', async () => {
    const h = await mount(twoSheets());
    registerReader(h.stateManager, (id, options) => h.vm().read(options));
    Object.assign(h.stateManager, {
      removeModuleState() {}, getModuleRevision: () => 1, getStructureRevision: () => 1, saveNow() {}, flushNow: async () => {},
    });
    const defs = [{ id: ID, phase: 'data' }];
    const runtime = createApiRuntime({
      stateManager: h.stateManager,
      moduleRegistry: { getAll: () => defs, get: (id) => defs.find((d) => d.id === id), getActiveCycle: () => 'dmaic', loadModule: async () => mod },
      i18n: { getLanguage: () => 'de', exists: () => false, t: (k) => k, tf: () => (k) => k },
      registry: { worksheet: API_REGISTRY.worksheet },
      getHelp: async () => null,
      appVersion: 'test',
      instances: liveInstances(() => h.vm()),
      consent: { ensure: async () => ({ ok: true }) },
      host: {
        isCompleted: () => false,
        getCurrentView: () => ({ instanceId: WS, module: ID, phase: 'data' }),
        openInstance: async (id) => ({ instanceId: id, module: ID, phase: 'data' }),
        getViewmodel: async () => h.vm(),
        addInstance: async () => { throw new Error('not in this test'); },
        removeInstance: async () => false,
        restoreInstance: async () => {},
        applyLiveState: () => {},
        historyBegin: () => h.inst.historyBegin(),
        historyEnd: () => h.inst.historyEnd(),
        settle: async () => {},
        isMounted: () => true,
        isDisplayed: () => true,
        notifyBackgroundChange: () => {},
      },
    });
    const ctx = {
      stateManager: h.stateManager,
      instanceId: 'stats-1',
      i18n: { t: (k) => k },
      instances: { interact: (stack) => runtime.interactAsModule(stack, { instanceId: null, moduleId: 'stats-table' }) },
    };
    const before = h.vm().model.sheets.map((sh) => sh.id);
    const plan = worksheetWrite().worksheet(WS).newSheet({ name: 'Zweites' })
      .column({ name: 'Kennzahl', type: 'text', values: ['n', 'Mittelwert'] })
      .column({ name: 'X', values: [3, 2] })
      .build();
    const out = await commitWorksheetWrite(ctx, plan);
    await settle();
    const sheets = h.vm().model.sheets;
    assertEqual(sheets.length, before.length + 1, 'ein neues Blatt');
    const added = sheets.find((sh) => !before.includes(sh.id));
    assertEqual(out.sheetId, added.id);
    assertEqual(out.instanceId, WS);
    assertEqual(added.name, 'Zweites 1', 'Name eindeutig');
    // Wie beim neuen Arbeitsblatt: die Daten füllen C1, C2 — keine leere Spalte davor; C3–C5 bleiben leer dahinter.
    assertDeepEqual(added.columns.slice(0, 2).map((c) => c.name), ['Kennzahl', 'X'], 'Daten vorn');
    assertDeepEqual(added.columns.slice(0, 2).map((c) => c.id), out.columnIds);
    assertTrue(added.data.columns.slice(2).every((vals) => vals.every((v) => v === null)), 'Rest leer');
    assertDeepEqual(added.data.columns[1].slice(0, 2), [3, 2]);
    assertEqual(h.vm().stepHistory('undo'), true);
    await settle();
    assertDeepEqual(h.vm().model.sheets.map((sh) => sh.id), before, 'Blatt und Spalten zurück');
    assertEqual(h.vm().canUndo, false, 'genau ein Schritt');
  });
});
