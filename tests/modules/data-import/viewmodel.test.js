/**
 * Datenimport: das Viewmodel im Browser (viewmodel/viewmodel.js) mit dem
 * echten Modul, einer schlanken Vorlage und Attrappen für stateManager,
 * Event-Bus und Meldungen. Prüft den Lauf `parse` (Quelle in der Closure,
 * Entprellung, nur das Ergebnis des letzten Laufs), das Klemmen des aktiven
 * Blatts, das Senden über den Schreibplan und die Typbeschriftung der Vorschau.
 */
import { suite, test, assertEqual, assertTrue, assertDeepEqual } from '../../test-utils.js';
import Alpine from '../../../vendor/alpinejs/csp.js';
import mod from '../../../js/modules/data-import/viewmodel/viewmodel.js';
import { createApiHost } from '../../../js/ui/api-host.js';
import { createApiRuntime } from '../../../js/core/api/api-runtime.js';
import { makeRevisionedInstances } from '../../helpers/instances-setup.js';
import { setFields } from '../../../js/core/model.js';
import { createSessionEntry } from '../../../js/core/session-state.js';
import { uid } from '../../../js/core/uid.js';
import { buildInitialWorksheetState } from '../../../js/core/worksheet-sheets.js';

const ID = 'data-import';
const TPL_KEY = `js/modules/${ID}/resources/view.html`;
const flush = () => new Promise((r) => setTimeout(r, 0));
const mounted = [];

/** Texte mit Parametern sichtbar; sonst der Schlüssel. */
const tf = (k, p) => (p ? `${k}${JSON.stringify(p)}` : k);

function ensureTemplate() {
  if (!Alpine.version) Alpine.start();
  if (document.querySelector(`template[data-tpl="${TPL_KEY}"]`)) return;
  // Schlankes Gerüst mit dem Namen der echten Vorlage
  const tpl = document.createElement('template');
  tpl.setAttribute('data-tpl', TPL_KEY);
  tpl.innerHTML = '<div x-data="dataImport"></div>';
  document.body.append(tpl);
}

/**
 * Modul einhängen. Der Store kennt die Phase `data` mit dieser Instanz;
 * `instances.interact` spielt den Stapel des Schreibwegs (`module.add`,
 * `renameSheet`, `writeColumns`) direkt auf dem Store nach.
 * @param {object|null} [model] gespeicherter Zustand der Instanz
 * @param {import('../../../js/core/session-state.js').SessionEntry} [session] was die vorige Ansicht hinterließ
 */
async function mount(model = null, session = undefined) {
  ensureTemplate();
  while (mounted.length) mounted.pop().remove();
  const states = { 'di-1': model };
  const phases = { data: [{ instanceId: 'di-1', moduleId: 'data-import', order: 0 }] };
  const notes = [];
  let projectConflict = false;
  const handlers = [];
  const bus = {
    on: (n, fn) => handlers.push([n, fn]),
    off: (n, fn) => { const i = handlers.findIndex(([a, f]) => a === n && f === fn); if (i >= 0) handlers.splice(i, 1); },
    emit: (n, p) => { for (const [a, f] of [...handlers]) if (a === n) f(p); },
  };
  /** Stellvertreter der API-Schicht für die drei Aktionen des Schreibwegs. */
  const interact = async (stack) => {
    const byId = new Map();
    const results = [];
    for (const action of stack) {
      const target = typeof action.instance === 'object' && action.instance
        ? byId.get(action.instance.$from)?.instanceId : action.instance;
      let result;
      if (action.op === 'module.add') {
        const instanceId = `ws-${phases.data.length}`;
        phases.data = [...phases.data, { instanceId, moduleId: 'worksheet', order: phases.data.length }];
        states[instanceId] = buildInitialWorksheetState('Sheet');
        result = { instanceId, module: 'worksheet', phase: 'data' };
      } else if (action.method === 'renameSheet') {
        const [{ id: sheetId, name }] = action.args;
        states[target] = { ...states[target], sheets: states[target].sheets.map((sh) => (sh.id === sheetId ? { ...sh, name } : sh)) };
        result = { instanceId: target, method: 'renameSheet', value: null };
      } else {
        const [{ sheetId, columns }] = action.args;
        const ids = [];
        for (const { to, name, type, values } of columns) {
          const sheets = states[target].sheets.map((sh) => {
            if (sh.id !== sheetId) return sh;
            const st = sh.state ?? { columns: [], rowCount: 0 };
            const cols = [...st.columns];
            const at = to === 'start' || to === 'append' ? -1 : cols.findIndex((c) => c.id === to);
            const next = { ...(at >= 0 ? cols[at] : { id: uid(), format: {} }), name, type: type ?? 'numeric', values: [...values] };
            if (at >= 0) cols[at] = next; else cols.push(next);
            ids.push(next.id);
            return { ...sh, state: { ...st, columns: cols, rowCount: Math.max(st.rowCount ?? 0, values.length) } };
          });
          states[target] = { ...states[target], sheets };
        }
        result = { instanceId: target, method: 'writeColumns', value: ids };
      }
      if (action.id) byId.set(action.id, result);
      results.push({ ok: true, id: action.id ?? null, result });
    }
    return { ok: true, results };
  };
  const context = {
    instances: { interact },
    instanceId: 'di-1',
    stateManager: {
      hasProjectConflict: () => projectConflict,
      get(path) {
        if (path === 'phases') return phases;
        if (path.startsWith('phases.')) return phases[path.slice(7)];
        return undefined;
      },
      set(path, value) { phases[path.slice(7)] = value; },
      getModuleState: (id) => states[id] ?? null,
      setModuleState: (id, s) => { states[id] = s; },
      removeModuleState: (id) => { delete states[id]; },
      getProjectCycle: () => 'dmaic',
    },
    i18n: { t: (k) => k, tf: () => tf, getLanguage: () => 'de' },
    eventBus: bus,
    notify: (msg, type) => notes.push([msg, type]),
    dialog: { confirm: async () => true },
    theme: 'light',
    language: 'de',
    session,
  };
  const container = document.createElement('div');
  document.body.append(container);
  mounted.push(container);
  await mod.init(container, context);
  await flush();
  const vm = () => Alpine.$data(container.querySelector('[x-data]'));
  return {
    vm, notes, states, phases,
    setProjectConflict: (value) => { projectConflict = value; },
    /** Einen Ablauf starten und sein Ergebnis liefern. */
    run: (name, args) => vm()._asyncTaskHost.start(name, args),
    /** Die auto-Abläufe zu Ende kommen lassen. */
    settle: () => vm()._asyncTaskHost.settle(5000),
  };
}

const CSV = 'A;B\n1;2\n3;4\n';
const csvOptions = (vm, over) => ({ csv: { ...vm.model.options.csv, ...over }, xlsx: { ...vm.model.options.xlsx }, aqdef: { ...vm.model.options.aqdef } });

function countedCsv(name, text) {
  const file = new File([text], name);
  let reads = 0;
  const stream = file.stream.bind(file);
  file.stream = () => { reads += 1; return stream(); };
  return { file, reads: () => reads };
}

suite('data-import: Viewmodel im Browser', () => {
  test('a refused model write preserves the accepted file, settings and preview', async () => {
    const h = await mount();
    const vm = h.vm();
    setFields(vm.model, { options: csvOptions(vm, { delimiter: 'semicolon' }) });
    vm.handleFile(new File([CSV], 'accepted.csv'));
    assertTrue(await h.settle());
    vm.takeAsText({ column: 0, on: true });
    assertTrue(await h.settle());
    const before = vm.read();
    const priorPreview = vm.previewColumns;
    const priorRows = vm.previewRows;
    const priorRevision = vm.state.previewRev;

    h.setProjectConflict(true);
    vm.handleFile(new File(['X;Y\n8;9\n'], 'candidate.csv'));
    assertTrue(await h.settle());

    const after = vm.read();
    assertDeepEqual(after.file, before.file);
    assertDeepEqual(after.options, before.options);
    assertDeepEqual(after.textColumns, before.textColumns);
    assertDeepEqual(vm.previewColumns, priorPreview);
    assertDeepEqual(vm.previewRows, priorRows);
    assertEqual(vm.state.previewRev, priorRevision);
    assertTrue(Boolean(after.asyncTasks.parse.error), 'the write refusal must remain visible');
  });

  test('manual delimiter reads a new file once, including after clearing text overrides', async () => {
    const h = await mount();
    const vm = h.vm();
    setFields(vm.model, { options: csvOptions(vm, { delimiter: 'comma' }) });
    const first = countedCsv('first.csv', 'A,B\n1,2\n3,4\n');

    vm.handleFile(first.file);
    assertTrue(await h.settle());
    assertEqual(first.reads(), 1);
    assertEqual(vm.state.previewRev, 1);

    vm.takeAsText({ column: 0, on: true });
    assertTrue(await h.settle());
    assertEqual(first.reads(), 2);
    assertEqual(vm.read().asyncTasks.parse.value.sheets[0].columns[0].type, 'text');
    const previousRevision = vm.state.previewRev;
    const second = countedCsv('second.csv', 'X,Y\n8,9\n');
    vm.handleFile(second.file);
    assertTrue(await h.settle());
    assertEqual(second.reads(), 1);
    assertEqual(vm.state.previewRev, previousRevision + 1);
    assertDeepEqual(vm.read().textColumns, []);
    assertDeepEqual(vm.read().asyncTasks.parse.value.sheets[0].columns,
      [{ name: 'X', type: 'numeric' }, { name: 'Y', type: 'numeric' }]);
  });

  test('importText liest CSV ein; read() nennt die Spalten mit Typ', async () => {
    const h = await mount();
    const out = await h.run('importText', { text: CSV, format: 'csv' });
    assertEqual(out.status, 'done');
    assertDeepEqual(out.value, { sheets: 1 });
    const read = h.vm().read();
    assertDeepEqual(read.asyncTasks.parse.value.sheets[0].columns, [{ name: 'A', type: 'numeric' }, { name: 'B', type: 'numeric' }]);
    assertEqual(read.asyncTasks.parse.value.sheets[0].rowCount, 2);
    assertEqual(read.file.source, 'text');
    assertEqual(read.file.formatId, 'csv');
    assertDeepEqual(read.activeParams, ['options.csv.preset', 'options.csv.delimiter', 'options.csv.hasHeader', 'options.csv.skipRows']);
  });

  test('a prepared import runs its parser without replacing the mounted preview', async () => {
    const h = await mount();
    const vm = h.vm();
    await h.run('importText', { text: CSV, format: 'csv' });
    const model = mod.loadDetached(vm.model.toJSON(), { instanceId: 'di-1' });
    const host = createApiHost({});
    const instanceRun = { assertScope() {}, isNew: () => false };
    const out = await host.withAgentViewmodel(vm, { model, instanceRun, instanceId: 'di-1', moduleId: ID },
      async prepared => {
        const task = await prepared._asyncTaskHost.start('importText', { text: 'X\n9\n', format: 'csv' });
        return { task, columns: prepared.parse?.sheets[0]?.columns };
      });
    assertDeepEqual(out.task.value, { sheets: 1 });
    assertDeepEqual(out.columns, [{ name: 'X', type: 'numeric' }]);
    assertDeepEqual(vm.parse.sheets[0].columns, [{ name: 'A', type: 'numeric' }, { name: 'B', type: 'numeric' }]);
  });

  test('public revisioned read uses the mounted parser status and the prepared model projection', async () => {
    const h = await mount();
    await h.run('importText', { text: CSV, format: 'csv' });
    const vm = h.vm();
    const workspace = { getLiveViewmodel: () => vm, isPending: () => false };
    const model = vm.model.toJSON();
    const made = await makeRevisionedInstances({ module: mod, moduleId: ID, workspace,
      states: { d1: { ...model, activeSheet: 9 } } });
    const apiHost = createApiHost({ workspace });
    const runtime = createApiRuntime({
      ...made, i18n: { t: key => key, getLanguage: () => 'de', tf: () => tf },
      getHelp: async () => null, appVersion: '1.2.3',
      registry: { [ID]: { available: true, schema: true, actions: {}, fields: {} } },
      consent: { ensure: async () => ({ ok: true }) },
      host: { isCompleted: () => false, isMounted: () => false, getAgentTaskStatus: apiHost.getAgentTaskStatus },
    });
    const out = await runtime.interact([{ op: 'instance.call', instance: 'd1', method: 'read' }]);
    assertEqual(out.ok, true, JSON.stringify(out));
    const projection = out.results[0].result.value;
    assertEqual(projection.activeSheet, 9);
    assertDeepEqual(projection.asyncTasks.parse.value, vm.read().asyncTasks.parse.value);
    assertEqual(vm.model.activeSheet, 0);
  });

  test('die gewählte Quelle ist nach einem Neuaufbau der Instanz noch da (Projektwechsel)', async () => {
    const session = createSessionEntry();
    const h = await mount(null, session);
    await h.run('importText', { text: CSV, format: 'csv' });
    const saved = JSON.parse(JSON.stringify(h.vm().model.toJSON()));
    await mod.destroy();
    const again = await mount(saved, session);
    await again.settle();
    assertEqual(again.vm().previewColumns.length, 2);
  });

  test('ein leerer Text ergibt null und einen Fehler unter asyncTasks.parse.error', async () => {
    const h = await mount();
    const out = await h.run('importText', { text: '', format: 'csv' });
    assertEqual(out.status, 'done');
    assertEqual(out.value, null);
    const status = h.vm().read().asyncTasks.parse;
    assertTrue(typeof status.error === 'string' && status.error !== '', 'Fehlertext fehlt');
    assertEqual(status.value, null);
  });

  test('format xlsx wird abgewiesen; der Grund nennt format', async () => {
    const h = await mount();
    const out = await h.run('importText', { text: CSV, format: 'xlsx' });
    assertEqual(out.status, 'rejected');
    assertTrue(/format/.test(out.reason), out.reason);
    assertEqual(h.vm().read().file, null);
  });

  test('zwei schnelle Wechsel des Trennzeichens: read() zeigt das Ergebnis des letzten Laufs', async () => {
    const h = await mount();
    await h.run('importText', { text: CSV, format: 'csv' });
    const vm = h.vm();
    setFields(vm.model, { options: csvOptions(vm, { delimiter: 'comma' }) });
    await flush();
    setFields(vm.model, { options: csvOptions(vm, { delimiter: 'semicolon' }) });
    await h.settle();
    const sheets = vm.read().asyncTasks.parse.value.sheets;
    assertEqual(sheets[0].columns.length, 2);
    assertEqual(vm.previewColumns.length, 2);
  });

  test('activeSheet über der Blattzahl: Vorschau und Senden nehmen Blatt 0', async () => {
    const h = await mount();
    await h.run('importText', { text: 'Tag;Preis\n2026-01-01;1,50 €\n2026-01-02;2,25 €\n', format: 'csv' });
    const vm = h.vm();
    setFields(vm.model, { activeSheet: 2 });
    await h.settle();
    assertEqual(vm.previewMeta, [tf('sheetCount', { count: 1 }), tf('columnCount', { count: 2 }), tf('rowCount', { count: 2 })].join(' · '));
    const out = await h.run('sendToWorksheet');
    assertEqual(out.status, 'done');
    const ws = h.states[out.value.instanceId];
    const cols = ws.sheets[0].state.columns;
    assertEqual(cols[0].name, 'Tag');
    assertEqual(cols[1].name, 'Preis');
  });

  test('selectSheet außerhalb der Blätter wirft mit param index', async () => {
    const h = await mount();
    await h.run('importText', { text: CSV, format: 'csv' });
    let err = null;
    try { h.vm().selectSheet({ index: 2 }); } catch (e) { err = e; }
    assertEqual(err?.param, 'index');
    h.vm().selectSheet({ index: 0 });
    assertEqual(h.vm().model.activeSheet, 0);
  });

  test('sendToWorksheet: neues Arbeitsblatt mit Spaltentypen date und currency', async () => {
    const h = await mount();
    await h.run('importText', { text: 'Tag;Preis\n2026-01-01;1,50 €\n2026-01-02;2,25 €\n2026-01-03;3,00 €\n', format: 'csv' });
    const out = await h.run('sendToWorksheet');
    assertEqual(out.status, 'done');
    const ws = h.states[out.value.instanceId];
    assertTrue(Boolean(ws), 'kein Arbeitsblatt im Store');
    const cols = ws.sheets[0].state.columns;
    assertEqual(cols[0].type, 'date');
    assertEqual(cols[1].type, 'currency');
    assertDeepEqual(cols[1].values.slice(0, 3), [1.5, 2.25, 3]);
    assertTrue(h.phases.data.some((i) => i.instanceId === out.value.instanceId), 'nicht in der Phase');
    assertDeepEqual(h.notes.at(-1), [tf('sentToWorksheet', { count: 2 }), 'success']);
  });

  const ODD = `Wert;Ort\n${[1, 2, 3, 4, 5, 6].map((n) => `${n};x`).join('\n')}\nkeine Angabe;y\n50 %;z\n`;

  test('texts that do not fit the type: named before, counted after sending', async () => {
    const h = await mount();
    const out = await h.run('importText', { text: ODD, format: 'csv' });
    assertDeepEqual(out.value, { sheets: 1, lost: 1, changed: 1 });
    const [col] = h.vm().read().asyncTasks.parse.value.sheets[0].columns;
    assertDeepEqual(col.lost.texts, [{ text: 'keine Angabe', count: 1 }]);
    assertDeepEqual(h.vm().lossRows.map((r) => [r.column, r.asText]), [[0, false]]);
    const sent = await h.run('sendToWorksheet');
    assertDeepEqual([sent.value.lost, sent.value.changed], [1, 1]);
    assertDeepEqual(h.notes.at(-1), [tf('sentWithLoss', { count: 2, lost: 1, changed: 1 }), 'warning']);
  });

  test('takeAsText keeps every cell and can be taken back', async () => {
    const h = await mount();
    await h.run('importText', { text: ODD, format: 'csv' });
    h.vm().takeAsText({ column: 0, on: true });
    await h.settle();
    assertDeepEqual(h.vm().lossRows.map((r) => [r.column, r.asText]), [[0, true]]);
    const sent = await h.run('sendToWorksheet');
    assertEqual('lost' in sent.value || 'changed' in sent.value, false);
    const [col] = h.states[sent.value.instanceId].sheets[0].state.columns.filter((c) => c.name);
    assertDeepEqual([col.type, col.values.slice(0, 8)], ['text', ['1', '2', '3', '4', '5', '6', 'keine Angabe', '50 %']]);
    assertEqual(h.notes.at(-1)[1], 'success');
    h.vm().takeAsText({ column: 0, on: false });
    await h.settle();
    assertEqual(h.vm().read().asyncTasks.parse.value.sheets[0].columns[0].type, 'numeric');
  });

  test('takeAsText: an unknown column is refused, a new source forgets the choice', async () => {
    const h = await mount();
    await h.run('importText', { text: ODD, format: 'csv' });
    let err = null;
    try { h.vm().takeAsText({ column: 2, on: true }); } catch (e) { err = e; }
    assertEqual(err?.param, 'column');
    h.vm().takeAsText({ column: 0, on: true });
    assertEqual(h.vm().model.textColumns.length, 1);
    await h.run('importText', { text: ODD, format: 'csv' });
    assertEqual(h.vm().model.textColumns.length, 0);
  });

  test('sendToWorksheet direkt nach einer Optionsänderung sendet das neue Ergebnis', async () => {
    const h = await mount();
    await h.run('importText', { text: 'A;B;C\n1;2;3\n4;5;6\n', format: 'csv' });
    const vm = h.vm();
    assertEqual(vm.shownSheet.columns.length, 3);
    setFields(vm.model, { options: csvOptions(vm, { delimiter: 'comma' }) });
    const out = await h.run('sendToWorksheet');
    assertEqual(out.status, 'done');
    const cols = h.states[out.value.instanceId].sheets[0].state.columns.filter((c) => c.name);
    assertEqual(cols.length, 1);
    assertEqual(cols[0].name, 'A;B;C');
  });

  test('sendToWorksheet während parse läuft: wartet und sendet das neue Ergebnis', async () => {
    const h = await mount();
    await h.run('importText', { text: CSV, format: 'csv' });
    const vm = h.vm();
    assertEqual(vm.shownSheet.columns.length, 2);
    setFields(vm.model, { options: csvOptions(vm, { delimiter: 'comma' }) });
    await flush();
    assertEqual(vm.read().asyncTasks.parse.running, true);
    const out = await h.run('sendToWorksheet');
    assertEqual(out.status, 'done');
    const cols = h.states[out.value.instanceId].sheets[0].state.columns.filter((c) => c.name);
    assertEqual(cols.length, 1);
    assertEqual(cols[0].name, 'A;B');
  });

  test('sendToWorksheet abgebrochen, während er auf parse wartet: nichts gesendet', async () => {
    const h = await mount();
    await h.run('importText', { text: CSV, format: 'csv' });
    const vm = h.vm();
    setFields(vm.model, { options: csvOptions(vm, { delimiter: 'comma' }) });
    await flush();
    const before = h.phases.data.length;
    const pending = h.run('sendToWorksheet');
    vm._asyncTaskHost.cancel('sendToWorksheet');
    assertEqual((await pending).status, 'cancelled');
    await h.settle();
    await flush();
    assertEqual(h.phases.data.length, before, 'trotz Abbruch ein Worksheet angelegt');
  });

  test('sendToWorksheet ohne Daten liefert null', async () => {
    const h = await mount();
    const out = await h.run('sendToWorksheet');
    assertEqual(out.status, 'done');
    assertEqual(out.value, null);
  });

  test('typeLabel einer Datumsspalte ist t(typeDate)', async () => {
    const h = await mount();
    await h.run('importText', { text: 'Tag;Wert\n2026-01-01;1\n2026-01-02;2\n', format: 'csv' });
    const vm = h.vm();
    assertEqual(vm.previewColumns[0].typeLabel, vm.t('typeDate'));
    assertEqual(vm.previewColumns[1].typeLabel, vm.t('typeNumeric'));
  });

  test('file ohne Quelle (instance.set): Wert null, kein Fehler', async () => {
    const h = await mount();
    const vm = h.vm();
    setFields(vm.model, { file: { name: 'a.csv', size: 3, formatId: 'csv', source: 'file' } });
    await h.settle();
    const status = vm.read().asyncTasks.parse;
    assertEqual(status.value, null);
    assertEqual(status.error, null);
  });

  test('gespeicherte Datei nach dem Neuladen: Status ohne Fehler, kein Wert, auch mit activeSheet 3', async () => {
    const h = await mount({
      _schema: { version: '1.0' },
      file: { name: 'b.xlsx', size: 10, formatId: 'xlsx', source: 'file' },
      options: { csv: {}, xlsx: { hasHeader: true }, aqdef: {} },
      activeSheet: 3,
    });
    await h.settle();
    const status = h.vm().read().asyncTasks.parse;
    assertEqual(status.value, null);
    assertEqual(status.error, null);
    assertEqual(h.vm().read().activeSheet, 3);
    assertDeepEqual(h.vm().previewColumns, []);
  });
});
