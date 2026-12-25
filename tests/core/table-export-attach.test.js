/**
 * Export button of a result table (core/table-export/attach.js): one button
 * at the table's top right, a menu with worksheet, xlsx, csv, json, and the
 * flows behind them. File I/O and the target dialog are injected fakes.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../test-utils.js';
import { attachTableExport, MENU_TEMPLATE } from '../../js/core/table-export/attach.js';
import { registerTableExportDirective } from '../../js/core/table-export/directive.js';
import { CHART_FIELDS_TEMPLATE } from '../../js/core/table-link/chart-fields.js';
import { NAME_TEMPLATE } from '../../js/core/table-snapshot/state-fields.js';
import { registerTableLinkDirective } from '../../js/core/table-link/link-directive.js';
import { createReactivity } from './fake-reactivity.js';

/** Inline the real menu template (or another one) as `<template data-tpl>` once. */
async function ensureTemplate(key = MENU_TEMPLATE) {
  if (document.querySelector(`template[data-tpl="${key}"]`)) return;
  const html = await (await fetch(new URL(`../../${key}`, import.meta.url), { cache: 'no-cache' })).text();
  const tpl = document.createElement('template');
  tpl.setAttribute('data-tpl', key);
  tpl.innerHTML = html;
  document.body.append(tpl);
}

const TEXTS = {
  'common.tableExport.button': 'Tabellenfunktionen',
  'common.tableExport.copy': 'Kopieren',
  'common.tableExport.copied': 'Tabelle kopiert.',
  'common.tableExport.copyFailed': 'Kopieren nicht möglich.',
  'common.tableExport.toWorksheet': 'Ins Arbeitsblatt …',
  'common.tableExport.toLinked': 'Verknüpft ins Arbeitsblatt …',
  'common.tableExport.chart.item': 'Diagramm aus Tabelle …',
  'common.tableExport.pin.item': 'Aufs Dashboard …',
  'common.tableExport.snapshot.remember': 'Stand merken …',
  'common.tableExport.snapshot.compareMany': 'Mit früherem Stand vergleichen …',
  'common.tableExport.snapshot.compare': 'Mit Stand vom {date} vergleichen …',
  'common.tableExport.chart.done': '{chart}: {table}, {worksheet}, {sheet}',
  'modules.bar.name': 'Säulendiagramm',
  'common.tableExport.xlsx': 'Excel (.xlsx)',
  'common.tableExport.csv': 'CSV',
  'common.tableExport.json': 'JSON',
  'common.tableExport.empty': 'Keine Daten zum Exportieren',
  'common.tableExport.readOnly': 'Das Projekt ist abgeschlossen.',
  'common.tableExport.running': 'Die Tabelle wird gerade übertragen.',
  'common.tableExport.invalid': 'Die Tabelle konnte nicht exportiert werden.',
  'common.tableExport.yes': 'Ja',
  'common.tableExport.no': 'Nein',
  'common.tableExport.emptyLabel': 'Spalte {n}',
  'common.tableExport.toWorksheetDone': '‚{table}‘ steht jetzt im Arbeitsblatt ‚{worksheet}‘, Blatt ‚{sheet}‘.',
  'common.asyncTask.rejected': 'Start nicht möglich: {reason}',
  'modules.stats.name': 'Statistik-Modul',
  'modules.worksheet.name': 'Arbeitsblatt',
};
const i18n = {
  t: (key, params) => (TEXTS[key] ?? key).replace(/\{(\w+)\}/g, (_, k) => String(params?.[k] ?? '')),
  getLanguage: () => 'de',
};

const TABLE = () => ({ title: 'Statistik', columns: [{ label: 'Kennzahl' }, { label: 'A' }], rows: [['Mittelwert', 1.5]] });

/**
 * A fixture: host with a table inside a container in the document, fake ui,
 * fake core tasks with a reactive status, spy io.
 * @param {{ data?: any, readOnly?: boolean, outcome?: any, target?: any }} [o]
 */
function setup(o = {}) {
  const rx = createReactivity();
  const state = rx.reactive({ table: o.data === undefined ? TABLE() : o.data });
  const status = rx.reactive({ running: false, progress: null, error: null, value: null });
  const root = document.createElement('div');
  if (o.readOnly) root.className = 'dmike--readonly';
  const host = document.createElement('div');
  const table = document.createElement('table');
  table.className = 'dmike-table';
  host.append(table);
  root.append(host);
  document.body.append(root);
  const calls = { runExport: [], choose: [], copy: [], start: [], notify: [], emit: [], errors: [] };
  const coreTasks = {
    status: (name) => { assertTrue(['tableToWorksheet', 'linkTable'].includes(name), name); return status; },
    start: async (name, args) => {
      calls.start.push({ name, args });
      return o.outcome ?? { status: 'done', value: { instanceId: 'ws9', sheetId: 's1', sheetName: 'Statistik 1', created: true } };
    },
  };
  const ui = {
    moduleId: 'stats',
    instanceId: 'src1',
    i18n,
    notify: (message, type) => calls.notify.push({ message, type }),
    dialog: { form: () => Promise.resolve(false) },
    services: {
      instances: { list: () => [{ instanceId: 'src1', title: 'Stichprobe' }, { instanceId: 'ws9', title: 'Rohdaten' }] },
      eventBus: { emit: (name, payload) => calls.emit.push({ name, payload }) },
      stateManager: {},
      coreTasks,
    },
  };
  const io = {
    copyTable: async (descriptor, opts) => {
      calls.copy.push({ descriptor, opts });
      if (o.copyError) throw o.copyError;
    },
    runExport: async (exportUi, fmt) => { calls.runExport.push({ ui: exportUi, fmt }); },
    chooseWorksheetTarget: async (args) => {
      calls.choose.push(args);
      return o.target === undefined ? { kind: 'new' } : o.target;
    },
  };
  const handle = attachTableExport(host, { read: () => state.table, ui, effect: rx.effect, io });
  const button = /** @type {HTMLButtonElement} */ (host.querySelector('.dmike-table-export__button'));
  const items = () => /** @type {HTMLButtonElement[]} */ ([...host.querySelectorAll('[role="menuitem"]')]);
  const item = (fmt) => items().find((b) => b.getAttribute('data-export') === fmt);
  const menu = () => /** @type {HTMLElement} */ (host.querySelector('[role="menu"]'));
  const cleanup = () => { handle.destroy(); root.remove(); };
  return { rx, state, status, root, host, table, button, items, item, menu, calls, handle, cleanup, ui, io };
}

/** A linkable table with columns for a chart. */
const CHARTABLE = () => ({
  title: 'Statistik', columns: [{ key: 'k', label: 'Kennzahl' }, { key: 'a', label: 'A' }], rows: [['Mittelwert', 1.5]],
  link: { table: 'stats', params: {} },
});

/** Inline the template of the chart fields once. */
async function ensureChartTemplate() {
  if (document.querySelector(`template[data-tpl="${CHART_FIELDS_TEMPLATE}"]`)) return;
  const tpl = document.createElement('template');
  tpl.setAttribute('data-tpl', CHART_FIELDS_TEMPLATE);
  tpl.innerHTML = await (await fetch(new URL(`../../${CHART_FIELDS_TEMPLATE}`, import.meta.url), { cache: 'no-cache' })).text();
  document.body.append(tpl);
}

/** A table that can be linked. */
const LINKABLE = () => ({ ...TABLE(), link: { table: 'stats', params: { q: 1 }, suffix: 'Nord' } });

const tick = () => new Promise((r) => setTimeout(r, 0));
const key = (el, k) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));

suite('table-export-attach', () => {
  test('inserts one button with data-export, aria-label and help key', async () => {
    await ensureTemplate();
    const f = setup();
    try {
      const buttons = f.host.querySelectorAll('button.dmike-table-export__button');
      assertEqual(buttons.length, 1);
      assertEqual(f.button.parentElement, f.host, 'without a header row the button sits on the host');
      assertTrue(f.host.classList.contains('dmike-table-export--corner'), 'corner fallback');
      assertTrue(f.host.classList.contains('dmike-table-export'));
      assertTrue(f.button.hasAttribute('data-export'));
      assertEqual(f.button.type, 'button');
      assertEqual(f.button.getAttribute('aria-haspopup'), 'menu');
      assertEqual(f.button.getAttribute('aria-label'), 'Tabellenfunktionen');
      assertEqual(f.button.getAttribute('data-help-key'), 'common.tableExport.help');
      const ic = f.button.querySelector('.icon');
      assertEqual(ic?.getAttribute('data-icon'), 'action.more');
      assertTrue(ic.classList.contains('icon--sm'));
    } finally { f.cleanup(); }
  });

  test('menu lists its items in order; the link item only for linkable tables', async () => {
    await ensureTemplate();
    const f = setup();
    try {
      assertTrue(f.menu().hidden, 'menu starts closed');
      f.button.click();
      assertTrue(!f.menu().hidden, 'menu open');
      assertEqual(f.button.getAttribute('aria-expanded'), 'true');
      assertDeepEqual(f.items().map((b) => b.getAttribute('data-export')), ['copy', 'worksheet', 'xlsx', 'csv', 'json']);
      assertEqual(f.host.querySelector('[data-help-key="common.tableExport.toLinkedHelp"]'), null, 'no help for a missing item');
      f.state.table = LINKABLE();
      await tick();
      assertDeepEqual(f.items().map((b) => b.getAttribute('data-export')), ['copy', 'worksheet', 'link', 'pin', 'snapshot', 'xlsx', 'csv', 'json']);
      assertDeepEqual(f.items().map((b) => b.textContent.trim()),
        ['Kopieren', 'Ins Arbeitsblatt …', 'Verknüpft ins Arbeitsblatt …', 'Aufs Dashboard …', 'Stand merken …', 'Excel (.xlsx)', 'CSV', 'JSON']);
      assertTrue(f.item('link').checkVisibility(), 'shown with a link');
      f.button.click();
      assertTrue(f.menu().hidden, 'second click closes');
    } finally { f.cleanup(); }
  });

  test('button disabled without rows, enabled after rows appear', async () => {
    await ensureTemplate();
    const f = setup({ data: { title: 'Statistik', columns: [{ label: 'A' }], rows: [] } });
    try {
      assertTrue(f.button.disabled, 'disabled without rows');
      assertEqual(f.button.title, 'Keine Daten zum Exportieren');
      f.state.table = TABLE();
      await tick();
      assertTrue(!f.button.disabled, 'enabled with rows');
      assertEqual(f.button.title, '');
    } finally { f.cleanup(); }
  });

  test('csv item calls runExport with descriptor mappers and file name', async () => {
    await ensureTemplate();
    const f = setup();
    try {
      f.button.click();
      f.item('csv').click();
      await tick();
      assertEqual(f.calls.runExport.length, 1);
      const { ui, fmt } = f.calls.runExport[0];
      assertEqual(fmt, 'csv');
      assertEqual(ui.exports.fileName, 'Stichprobe – Statistik');
      assertDeepEqual(ui.exports.table()[0], ['Kennzahl', 'A']);
      assertEqual(ui.component, null);
      assertEqual(ui.moduleId, 'stats');
      assertTrue(f.menu().hidden, 'menu closes on choice');
    } finally { f.cleanup(); }
  });

  test('untitled instance falls back to the module name', async () => {
    await ensureTemplate();
    const f = setup();
    try {
      f.ui.services.instances.list = () => [{ instanceId: 'src1', title: '' }];
      f.button.click();
      f.item('json').click();
      await tick();
      assertEqual(f.calls.runExport[0].ui.exports.fileName, 'Statistik-Modul – Statistik');
    } finally { f.cleanup(); }
  });

  test('worksheet item disabled in read-only project', async () => {
    await ensureTemplate();
    const f = setup({ readOnly: true });
    try {
      f.button.click();
      const ws = f.item('worksheet');
      assertTrue(ws.disabled, 'worksheet disabled');
      assertEqual(ws.title, 'Das Projekt ist abgeschlossen.');
      assertTrue(!f.item('csv').disabled, 'file export stays usable');
      ws.click();
      await tick();
      assertEqual(f.calls.choose.length, 0);
      assertEqual(f.calls.start.length, 0);
    } finally { f.cleanup(); }
  });

  test('worksheet item disabled while the core task runs', async () => {
    await ensureTemplate();
    const f = setup();
    try {
      f.status.running = true;
      await tick();
      f.button.click();
      assertTrue(f.item('worksheet').disabled);
      assertEqual(f.item('worksheet').title, 'Die Tabelle wird gerade übertragen.');
      f.status.running = false;
      await tick();
      assertTrue(!f.item('worksheet').disabled);
    } finally { f.cleanup(); }
  });

  test('to the dashboard: for linkable tables only, disabled in a read-only project', async () => {
    await ensureTemplate();
    const plain = setup();
    try {
      plain.button.click();
      assertEqual(plain.item('pin'), undefined);
    } finally { plain.cleanup(); }
    const f = setup({ readOnly: true, data: LINKABLE() });
    try {
      f.button.click();
      assertTrue(f.item('pin').disabled);
      assertEqual(f.item('pin').title, 'Das Projekt ist abgeschlossen.');
    } finally { f.cleanup(); }
  });

  test('to the dashboard: the pin of the task is stored', async () => {
    await ensureTemplate();
    const pin = { source: 'src1', table: 'stats', params: { q: 1 }, suffix: 'Nord', lang: 'de', title: 'Stichprobe', value: null };
    const f = setup({ data: { ...LINKABLE(), columns: [{ key: 'k', label: 'Kennzahl' }, { key: 'l', label: 'Text' }], rows: [['a', 'b']] }, outcome: { status: 'done', value: pin } });
    const stored = [];
    f.ui.services.stateManager = { get: () => undefined, set: (path, value) => stored.push([path, value]) };
    try {
      f.button.click();
      f.item('pin').click();
      await tick();
      await tick();
      assertDeepEqual(f.calls.start.map((c) => c.name), ['pinTable']);
      assertEqual(stored[0][0], 'dashboard.tables');
      assertDeepEqual(Object.values(stored[0][1]), [pin]);
    } finally { f.cleanup(); }
  });

  test('the open menu keeps Escape for itself and closes when the focus leaves it', async () => {
    await ensureTemplate();
    const f = setup();
    const outside = document.createElement('button');
    f.root.append(outside);
    try {
      const owns = () => f.menu().hasAttribute('data-dialog-owns-escape');
      assertTrue(!owns());
      f.button.click();
      assertTrue(owns());
      key(f.items()[0], 'Escape');
      assertTrue(f.menu().hidden && !owns());
      f.button.click();
      f.items()[0].dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: f.items()[1] }));
      assertTrue(!f.menu().hidden, 'moving inside the menu');
      f.items()[0].dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: outside }));
      assertTrue(f.menu().hidden && !owns());
    } finally { f.cleanup(); }
  });

  test('states: remember always, compare only with one; a completed project only compares', async () => {
    await ensureTemplate();
    await ensureTemplate(NAME_TEMPLATE);
    const TABLE_NOW = { title: 'Statistik', columns: [{ key: 'k', label: 'Kennzahl', type: 'text' }], rows: [['a']] };
    const state = (id) => ({ ...TABLE_NOW, id, table: 'stats', params: { q: 1 }, lang: 'de', date: '2026-12-25T12:00:00.000Z', rowId: ['k'] });
    for (const readOnly of [false, true]) {
      const phases = { measure: [{ instanceId: 'src1', moduleId: 'stats' }] };
      const f = setup({ data: LINKABLE(), readOnly, outcome: { status: 'done', value: TABLE_NOW } });
      f.ui.services.stateManager = { get: () => phases, set: (path, value) => { phases[path.split('.')[1]] = value; } };
      f.ui.dialog.form = async () => true;
      const reopen = () => { if (!f.menu().hidden) f.button.click(); f.button.click(); };
      try {
        reopen();
        assertEqual(f.item('snapshot').textContent.trim(), 'Stand merken …');
        assertEqual(f.item('snapshot').disabled, readOnly);
        assertEqual(f.item('compare'), undefined);
        if (!readOnly) {
          f.item('snapshot').click();
          await tick(); await tick();
          assertDeepEqual(f.calls.start.map((c) => [c.name, c.args.lang]), [['snapshotTable', 'de']]);
          assertEqual(f.calls.notify[0].type, 'success');
        } else phases.measure[0].tableSnapshots = { 'stats:{"q":1}': [state('s1')] };
        reopen();
        assertTrue(/^Mit Stand vom \d\d\.\d\d\.\d{4} vergleichen …$/.test(f.item('compare').textContent.trim()), f.item('compare').textContent);
        assertTrue(!f.item('compare').disabled);
        assertEqual(f.item('snapshot').disabled, readOnly, 'several states are possible');
        const order = f.items().map((b) => b.getAttribute('data-export'));
        assertDeepEqual(order.slice(order.indexOf('pin'), order.indexOf('xlsx')), ['pin', 'snapshot', 'compare']);
        phases.measure[0].tableSnapshots = { 'stats:{"q":1}': [state('s1'), state('s2')] };
        reopen();
        assertEqual(f.item('compare').textContent.trim(), 'Mit früherem Stand vergleichen …');
      } finally { f.cleanup(); }
    }
  });

  test('link item disabled in a read-only project and while a task runs', async () => {
    await ensureTemplate();
    const f = setup({ readOnly: true, data: LINKABLE() });
    try {
      f.button.click();
      assertTrue(f.item('link').disabled);
      assertEqual(f.item('link').title, 'Das Projekt ist abgeschlossen.');
    } finally { f.cleanup(); }
    const g = setup({ data: LINKABLE() });
    try {
      g.status.running = true;
      await tick();
      g.button.click();
      assertTrue(g.item('link').disabled);
    } finally { g.cleanup(); }
  });

  test('link flow starts the core task with the fixed link and the language', async () => {
    await ensureTemplate();
    const f = setup({ data: LINKABLE() });
    try {
      f.button.click();
      f.item('link').click();
      await tick(); await tick();
      assertEqual(typeof f.calls.choose[0].accepts, 'function', 'the dialog offers only worksheets with links');
      const { name, args } = f.calls.start[0];
      assertEqual(name, 'linkTable');
      assertDeepEqual(args, {
        sourceInstanceId: 'src1', link: { table: 'stats', params: { q: 1 }, suffix: 'Nord' }, lang: 'de', target: { kind: 'new' },
      });
      assertDeepEqual(f.calls.emit, [], 'a new worksheet is shown when it is added');
      assertEqual(f.calls.notify[0].type, 'success');
    } finally { f.cleanup(); }
  });

  test('chart item only for a linkable table with columns for a chart', async () => {
    await ensureTemplate();
    const f = setup({ data: LINKABLE() });
    try {
      assertEqual(f.item('chart'), undefined, 'columns without a key');
      f.state.table = CHARTABLE();
      await tick();
      assertDeepEqual(f.items().map((b) => b.getAttribute('data-export')), ['copy', 'worksheet', 'link', 'chart', 'pin', 'snapshot', 'xlsx', 'csv', 'json']);
      f.state.table = { ...CHARTABLE(), link: undefined };
      await tick();
      assertEqual(f.item('chart'), undefined, 'not linkable');
    } finally { f.cleanup(); }
    const g = setup({ readOnly: true, data: CHARTABLE() });
    try {
      g.button.click();
      assertTrue(g.item('chart').disabled, 'read-only project');
    } finally { g.cleanup(); }
  });

  test('chart flow links the table together with the chosen chart', async () => {
    await ensureTemplate();
    await ensureChartTemplate();
    const f = setup({ data: CHARTABLE(), outcome: { status: 'done', value: { instanceId: 'ws9', sheetId: 's1', sheetName: 'S', created: false } } });
    try {
      f.button.click();
      f.item('chart').click();
      await tick(); await tick();
      const asked = f.calls.choose[0];
      assertEqual(typeof asked.accepts, 'function', 'only worksheets with links');
      assertEqual(asked.fields.querySelectorAll('select').length, 3);
      const { name, args } = f.calls.start[0];
      assertEqual(name, 'linkTable');
      assertDeepEqual(args.chart, { module: 'bar', x: 'k', y: 'a' });
      assertDeepEqual(f.calls.emit, [], 'the new chart stays in front');
      assertEqual(f.calls.notify[0].message, 'Säulendiagramm: Statistik, Rohdaten, S');
    } finally { f.cleanup(); }
  });

  test('copy works in a read-only project and reports a refused clipboard', async () => {
    await ensureTemplate();
    const f = setup({ readOnly: true });
    try {
      f.button.click();
      f.item('copy').click();
      await tick();
      assertEqual(f.calls.copy[0].descriptor.title, 'Statistik');
      assertDeepEqual(f.calls.copy[0].opts, { lang: 'de', yesNo: ['Ja', 'Nein'] });
      assertDeepEqual(f.calls.notify, [{ message: 'Tabelle kopiert.', type: 'success' }]);
    } finally { f.cleanup(); }
    const g = setup({ copyError: new Error('denied') });
    try {
      g.button.click();
      g.item('copy').click();
      await tick();
      assertDeepEqual(g.calls.notify, [{ message: 'Kopieren nicht möglich.', type: 'error' }]);
    } finally { g.cleanup(); }
  });

  test('directive: x-table-link links on click and is disabled without rows', async () => {
    await ensureTemplate();
    const f = setup({ data: LINKABLE() });
    const el = document.createElement('button');
    f.root.append(el);
    /** @type {any} */
    let handler = null;
    registerTableLinkDirective({
      directive: (name, fn) => { assertEqual(name, 'table-link'); handler = fn; },
      $data: () => ({ _ui: f.ui, answers: () => f.state.table }),
    }, f.io);
    const cleanups = [];
    try {
      handler(el, { expression: 'answers' }, { effect: f.rx.effect, cleanup: (fn) => cleanups.push(fn) });
      assertTrue(!el.disabled);
      el.click();
      await tick(); await tick();
      assertEqual(f.calls.start[0].name, 'linkTable');
      f.state.table = { ...LINKABLE(), rows: [] };
      await tick();
      assertTrue(el.disabled);
      assertEqual(el.title, 'Keine Daten zum Exportieren');
    } finally {
      for (const fn of cleanups) fn();
      f.cleanup();
    }
  });

  test('worksheet flow starts the core task', async () => {
    await ensureTemplate();
    const f = setup();
    try {
      f.button.click();
      f.item('worksheet').click();
      await tick(); await tick();
      assertEqual(f.calls.choose.length, 1);
      assertEqual(f.calls.choose[0].tableTitle, 'Statistik');
      assertEqual(f.calls.choose[0].dialog, f.ui.dialog);
      assertEqual(f.calls.start.length, 1);
      const { name, args } = f.calls.start[0];
      assertEqual(name, 'tableToWorksheet');
      assertEqual(args.sourceInstanceId, 'src1');
      assertDeepEqual(args.target, { kind: 'new' });
      assertDeepEqual(args.yesNo, ['Ja', 'Nein']);
      assertEqual(args.descriptor.title, 'Statistik');
      assertDeepEqual(f.calls.emit, [], 'a new worksheet is shown when it is added');
      assertDeepEqual(f.calls.notify, [{ message: '‚Statistik‘ steht jetzt im Arbeitsblatt ‚Rohdaten‘, Blatt ‚Statistik 1‘.', type: 'success' }]);
    } finally { f.cleanup(); }
  });

  test('a sheet in an existing worksheet is shown when it is written', async () => {
    await ensureTemplate();
    const f = setup({ outcome: { status: 'done', value: { instanceId: 'ws9', sheetId: 's1', sheetName: 'Statistik 1', created: false } } });
    try {
      f.button.click();
      f.item('worksheet').click();
      await tick(); await tick();
      assertDeepEqual(f.calls.emit, [{ name: 'module:activated', payload: { instanceId: 'ws9' } }]);
    } finally { f.cleanup(); }
  });

  test('cancelled target dialog starts nothing', async () => {
    await ensureTemplate();
    const f = setup({ target: null });
    try {
      f.button.click();
      f.item('worksheet').click();
      await tick(); await tick();
      assertEqual(f.calls.start.length, 0);
      assertEqual(f.calls.notify.length, 0);
    } finally { f.cleanup(); }
  });

  test('rejected core task notifies the reason', async () => {
    await ensureTemplate();
    const f = setup({ outcome: { status: 'rejected', reason: 'läuft schon' } });
    try {
      f.button.click();
      f.item('worksheet').click();
      await tick(); await tick();
      assertDeepEqual(f.calls.notify, [{ message: 'Start nicht möglich: läuft schon', type: 'error' }]);
      assertEqual(f.calls.emit.length, 0);
    } finally { f.cleanup(); }
  });

  test('descriptor read at click, not at attach', async () => {
    await ensureTemplate();
    const f = setup();
    try {
      f.state.table = { title: 'Neu', columns: [{ label: 'X' }], rows: [[7]] };
      f.button.click();
      f.item('csv').click();
      await tick();
      assertDeepEqual(f.calls.runExport[0].ui.exports.table(), [['X'], [7]]);
      assertEqual(f.calls.runExport[0].ui.exports.fileName, 'Stichprobe – Neu');
    } finally { f.cleanup(); }
  });

  test('invalid descriptor notifies once and logs', async () => {
    await ensureTemplate();
    const f = setup();
    const orig = console.error;
    const logged = [];
    console.error = (...a) => logged.push(a);
    try {
      f.state.table = { title: 'Kaputt', columns: [{ label: 'A' }], rows: [[1, 2]] };
      f.button.click();
      f.item('csv').click();
      await tick();
      assertEqual(f.calls.runExport.length, 0);
      assertDeepEqual(f.calls.notify, [{ message: 'Die Tabelle konnte nicht exportiert werden.', type: 'error' }]);
      assertEqual(logged.length, 1);
    } finally { console.error = orig; f.cleanup(); }
  });

  test('Escape closes menu and refocuses button', async () => {
    await ensureTemplate();
    const f = setup();
    try {
      f.button.click();
      assertEqual(document.activeElement, f.items()[0], 'first item focused on open');
      key(document.activeElement, 'ArrowDown');
      assertEqual(document.activeElement, f.items()[1]);
      key(document.activeElement, 'ArrowUp');
      key(document.activeElement, 'ArrowUp');
      assertEqual(document.activeElement, f.item('json'), 'ArrowUp wraps to the last item');
      key(document.activeElement, 'Escape');
      assertTrue(f.menu().hidden);
      assertEqual(document.activeElement, f.button);
      assertEqual(f.button.getAttribute('aria-expanded'), 'false');
    } finally { f.cleanup(); }
  });

  test('menu opens in the top layer below the button, right-aligned', async () => {
    await ensureTemplate();
    const f = setup();
    // A clipping scroll container around the host must not cut the menu.
    f.root.style.cssText = 'overflow-x: auto; width: 400px; height: 40px';
    try {
      f.button.click();
      assertTrue(f.menu().matches(':popover-open'), 'menu is an open popover');
      const b = f.button.getBoundingClientRect();
      const m = f.menu().getBoundingClientRect();
      assertTrue(Math.abs(m.right - b.right) <= 1, `right edges align (${m.right} vs ${b.right})`);
      assertTrue(m.top >= b.bottom, 'menu below the button');
      f.button.click();
      assertTrue(!f.menu().matches(':popover-open') && f.menu().hidden, 'closed again');
    } finally { f.cleanup(); }
  });

  test('scrolling closes the open menu', async () => {
    await ensureTemplate();
    const f = setup();
    try {
      f.button.click();
      f.root.dispatchEvent(new Event('scroll'));
      assertTrue(f.menu().hidden);
      assertEqual(f.button.getAttribute('aria-expanded'), 'false');
    } finally { f.cleanup(); }
  });

  test('click outside closes the menu', async () => {
    await ensureTemplate();
    const f = setup();
    try {
      f.button.click();
      document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      assertTrue(f.menu().hidden);
    } finally { f.cleanup(); }
  });

  test('focus returns to the button after the dialog', async () => {
    await ensureTemplate();
    for (const target of [{ kind: 'new' }, null]) {
      const f = setup({ target });
      try {
        f.button.click();
        f.item('worksheet').click();
        await tick(); await tick();
        assertEqual(document.activeElement, f.button, `after ${target ? 'confirm' : 'cancel'}`);
      } finally { f.cleanup(); }
    }
  });

  test('button sits in a narrow last header cell, not over the last heading', async () => {
    await ensureTemplate();
    const f = setup();
    try {
      f.table.innerHTML = '<thead><tr><th>Kennzahl</th><th>A</th></tr></thead><tbody><tr><td>Mittelwert</td><td>1,5</td></tr></tbody>';
      await tick();
      const head = f.table.tHead.rows[0];
      const cell = head.lastElementChild;
      assertTrue(cell.classList.contains('dmike-table-export__cell'), 'own last header cell');
      assertEqual(cell.tagName, 'TH');
      assertEqual(f.button.parentElement, cell, 'button inside the cell');
      assertDeepEqual([...head.cells].slice(0, 2).map((c) => c.textContent), ['Kennzahl', 'A'], 'headings untouched');
      assertTrue(!f.host.classList.contains('dmike-table-export--corner'), 'no corner fallback');
      assertEqual(f.table.tBodies[0].rows[0].cells.length, 2, 'body rows get no cell');
    } finally { f.cleanup(); }
  });

  test('a header row rendered later gets the button; a replaced table too', async () => {
    await ensureTemplate();
    const f = setup();
    try {
      f.table.innerHTML = '<thead><tr><th>A</th></tr></thead>';
      await tick();
      assertEqual(f.button.closest('th')?.parentElement, f.table.tHead.rows[0]);
      const next = document.createElement('table');
      next.className = 'dmike-table';
      next.innerHTML = '<thead><tr><th>B</th></tr></thead>';
      f.table.replaceWith(next);
      await tick();
      assertEqual(f.button.closest('th')?.parentElement, next.tHead.rows[0], 'moved into the new table');
      assertEqual(next.tHead.rows[0].lastElementChild, f.button.closest('th'), 'still the last cell');
      const extra = document.createElement('th');
      extra.textContent = 'C';
      next.tHead.rows[0].append(extra);
      await tick();
      assertEqual(next.tHead.rows[0].lastElementChild, f.button.closest('th'), 'a heading added later stays before it');
    } finally { f.cleanup(); }
  });

  test('directive: x-table-export:b passes the scope value b to the method', async () => {
    await ensureTemplate();
    const f = setup();
    const el = document.createElement('div');
    el.innerHTML = '<table class="dmike-table"><thead><tr><th>A</th></tr></thead></table>';
    f.root.append(el);
    const seen = [];
    const block = { key: 'q1' };
    const data = { _ui: f.ui, b: block, blockExport(b) { seen.push(b); return TABLE(); }, plainExport() { seen.push('plain'); return TABLE(); } };
    /** @type {any} */
    let handler = null;
    const fakeAlpine = { directive: (name, fn) => { assertEqual(name, 'table-export'); handler = fn; }, $data: () => data };
    registerTableExportDirective(fakeAlpine);
    const cleanups = [];
    try {
      handler(el, { expression: 'blockExport', value: 'b' }, { effect: f.rx.effect, cleanup: (fn) => cleanups.push(fn) });
      handler(el, { expression: 'plainExport', value: '' }, { effect: f.rx.effect, cleanup: (fn) => cleanups.push(fn) });
      assertTrue(seen.includes(block), 'method got the loop value');
      assertTrue(seen.includes('plain'), 'without a value the method gets no argument');
    } finally {
      for (const fn of cleanups) fn();
      f.cleanup();
    }
  });

  test('destroy removes button and listeners', async () => {
    await ensureTemplate();
    const f = setup();
    f.handle.destroy();
    assertEqual(f.host.querySelector('.dmike-table-export__button'), null);
    assertEqual(f.host.querySelector('[role="menu"]'), null);
    assertTrue(!f.host.classList.contains('dmike-table-export'));
    assertTrue(!f.host.classList.contains('dmike-table-export--corner'));
    assertEqual(f.host.firstElementChild, f.table, 'table untouched');
    assertEqual(f.host.querySelector('.dmike-table-export__cell'), null, 'header cell removed');
    f.state.table = { title: 'x', columns: [{ label: 'A' }], rows: [] };
    await tick();
    document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    f.root.remove();
  });
});
