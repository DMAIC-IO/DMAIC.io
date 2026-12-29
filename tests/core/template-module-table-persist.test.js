/**
 * Entprelltes Speichern für Models mit table() (createModule, P5) und flushPersist.
 */
import { suite, test, assertEqual, assertTrue, assertDeepEqual } from '../test-utils.js';
import Alpine from '../../vendor/alpinejs/csp.js';
import { createModule } from '../../js/core/template-module.js';
import { defineModel, table, number, command, markTableChanged, schemaHasTable, list, object, text } from '../../js/core/model.js';
import { TableData } from '../../js/core/table-data.js';
import { Workspace } from '../../js/ui/workspace.js';

/** A Model of its own per module: `createModule` names the Model after the module id. */
const own = (M) => class extends M {};

const Doc = defineModel({
  fields: { data: table(), n: number({ default: 0 }) },
  commands: {
    setCell: command({
      params: { r: number(), v: number() },
      run({ r, v }) { this.data.columns[0][r] = v; markTableChanged(this, this.data); },
    }),
  },
});

let seq = 0;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const flush = async () => { await wait(0); await wait(0); };

/** Rows of a table above the at-once limit (100 000 cells): saved only after the delay. */
const LARGE = 100_001;

async function mount({ project, rows = 3 } = {}) {
  if (!Alpine.version) Alpine.start();
  const id = `tbl-persist-${++seq}`;
  const key = `js/modules/${id}/resources/view.html`;
  const tpl = document.createElement('template');
  tpl.setAttribute('data-tpl', key);
  tpl.innerHTML = `<div x-data="${id.replace(/-(\w)/g, (_, c) => c.toUpperCase())}"><input class="n" x-model="model.n"></div>`;
  document.body.append(tpl);
  const calls = [];
  const context = {
    instanceId: `${id}-1`,
    instances: Object.freeze({ list: () => [], read: async () => ({}), interact: async () => ({ ok: true }) }),
    stateManager: {
      getModuleState: () => ({ data: { rowCount: rows, columns: [Array.from({ length: rows }, (_, i) => i + 1)] }, n: 0 }),
      setModuleState: (_id, s) => { calls.push(s); },
      getProjectCycle: () => 'dmaic',
      getActiveProjectId: () => project?.id,
      getProjectEpoch: () => project?.epoch,
      get: () => undefined,
    },
    i18n: { t: (k) => k, tf: () => (k) => k, getLanguage: () => 'de' },
    eventBus: { on: () => {}, off: () => {}, emit: () => {} },
    notify: () => {},
    dialog: { confirm: async () => true },
    theme: 'light',
    language: 'de',
  };
  const mod = createModule({
    descriptor: { id, phase: 'define' },
    Model: own(Doc),
    view: () => ({}),
  });
  const container = document.createElement('div');
  document.body.append(container);
  await mod.init(container, context);
  await wait(200); // Entprellung aus dem Anlauf abwarten
  calls.length = 0;
  const data = () => Alpine.$data(container.querySelector('[x-data]'));
  return { mod, container, data, calls, context };
}

suite('createModule table() — entprelltes Speichern', () => {
  test('schemaHasTable erkennt table() rekursiv', () => {
    assertTrue(schemaHasTable(Doc.schema));
    assertEqual(schemaHasTable(defineModel({ fields: { a: text() } }).schema), false);
    assertTrue(schemaHasTable(defineModel({ fields: { l: list(object({ t: table() })) } }).schema));
  });

  test('small table: the first change after a pause is saved at once', async () => {
    const { data, calls } = await mount();
    data().model.setCell({ r: 0, v: 9 });
    await flush();
    assertEqual(calls.length, 1, 'saved without the delay');
    assertEqual(calls[0].data.columns[0][0], 9);
    await wait(250);
    assertEqual(calls.length, 1, 'a single change is not saved a second time');
  });

  test('small table: further changes within the window end in one trailing save', async () => {
    const { data, calls } = await mount();
    for (let k = 0; k < 10; k++) { data().model.setCell({ r: k % 3, v: k }); await wait(5); }
    await wait(300);
    assertEqual(calls.length, 2, 'the first change at once, the rest together');
    assertEqual(calls[0].data.columns[0][0], 0);
    assertDeepEqual(calls[1].data.columns[0], [9, 7, 8]);
  });

  test('small table: after the pause the next change is saved at once again', async () => {
    const { data, calls } = await mount();
    data().model.setCell({ r: 0, v: 9 });
    await wait(250);
    data().model.setCell({ r: 1, v: 8 });
    await flush();
    assertEqual(calls.length, 2);
    assertEqual(calls[1].data.columns[0][1], 8);
  });

  test('large table: nothing is saved at once, after 150 ms it is', async () => {
    const { data, calls } = await mount({ rows: LARGE });
    data().model.setCell({ r: 0, v: 9 });
    await flush();
    assertEqual(calls.length, 0, 'not yet');
    await wait(250);
    assertEqual(calls.length, 1);
    assertEqual(calls[0].data.columns[0][0], 9);
  });

  test('large table: ten changes within 100 ms end in exactly one setModuleState', async () => {
    const { data, calls } = await mount({ rows: LARGE });
    for (let k = 0; k < 10; k++) { data().model.setCell({ r: k % 3, v: k }); await wait(5); }
    await wait(300);
    assertEqual(calls.length, 1);
    assertDeepEqual(calls[0].data.columns[0].slice(0, 3), [9, 7, 8]);
  });

  test('flushPersist schreibt sofort', async () => {
    const { mod, data, calls } = await mount({ rows: LARGE });
    data().model.setCell({ r: 1, v: 5 });
    await flush();
    mod.flushPersist();
    assertEqual(calls.length, 1);
    assertEqual(calls[0].data.columns[0][1], 5);
    await wait(250);
    assertEqual(calls.length, 1, 'der Entpreller schreibt nicht noch einmal');
  });

  test('destroy innerhalb der Entprellung schreibt', async () => {
    const { mod, data, calls } = await mount({ rows: LARGE });
    data().model.setCell({ r: 2, v: 4 });
    await flush();
    assertEqual(calls.length, 0);
    await mod.destroy();
    assertEqual(calls.length, 1);
    assertEqual(calls[0].data.columns[0][2], 4);
  });

  test('ein Nicht-Tabellenfeld per x-model wird ebenfalls gespeichert', async () => {
    const { container, calls, mod } = await mount();
    const input = container.querySelector('.n');
    input.value = '42';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await flush();
    mod.flushPersist();
    assertEqual(calls.length, 1);
    assertEqual(calls[0].n, 42);
  });

  test('der gespeicherte Stand teilt keine Arrays mit dem Model', async () => {
    const { mod, data, calls } = await mount({ rows: LARGE });
    data().model.setCell({ r: 0, v: 9 });
    await flush();
    mod.flushPersist();
    const saved = calls[0];
    assertTrue(!(saved.data instanceof TableData));
    data().model.setCell({ r: 0, v: 11 });
    assertEqual(saved.data.columns[0][0], 9, 'der gespeicherte Stand ändert sich nicht');
  });

  test('Projektwechsel innerhalb der Entprellung: der Timer schreibt nicht ins neue Projekt', async () => {
    const project = { id: 'p1' };
    const { data, calls } = await mount({ project, rows: LARGE });
    data().model.setCell({ r: 0, v: 9 });
    await flush();
    project.id = 'p2';
    await wait(250);
    assertEqual(calls.length, 0);
  });

  test('destroy cannot flush a pending model into a reopened copy of its own project', async () => {
    const project = { id: 'p1', epoch: 1 };
    const { mod, data, calls } = await mount({ project, rows: LARGE });
    data().model.setCell({ r: 0, v: 9 });
    await flush();
    assertEqual(calls.length, 0, 'the change is still pending');
    project.epoch += 2;
    await mod.destroy();
    assertEqual(calls.length, 0);
  });

  test('tearing down a committed scoped removal cannot flush its pending model', async () => {
    const { mod, container, context, data, calls } = await mount({ rows: LARGE });
    const id = context.instanceId;
    const phases = { define: [{ instanceId: id, moduleId: mod.id }] };
    const removed = [];
    const ws = Object.assign(Object.create(Workspace.prototype), {
      _instances: new Map([[id, mod]]), _containers: new Map([[id, container]]), _pending: new Map(),
      _eventBus: context.eventBus, _showPhase: () => {},
      _stateManager: {
        isCompleted: () => false,
        get: (path) => path === 'phases' ? phases : phases[path.slice(7)],
        set: (path, value) => { phases[path.slice(7)] = value; },
        removeModuleState: (instanceId) => { removed.push(instanceId); },
      },
    });
    data().model.setCell({ r: 0, v: 9 });
    await flush();
    assertEqual(calls.length, 0, 'the change is still pending');
    assertEqual(await ws.removeInstance(id, () => true, () => true), true);
    await wait(250); // past the debounce window: a surviving timer would have saved by now
    assertDeepEqual(removed, [id]);
    assertEqual(calls.length, 0, 'nothing was saved');
  });

  test('Projektwechsel innerhalb der Entprellung: destroy schreibt nicht ins neue Projekt', async () => {
    const project = { id: 'p1' };
    const { mod, data, calls } = await mount({ project, rows: LARGE });
    data().model.setCell({ r: 0, v: 9 });
    await flush();
    project.id = 'p2';
    await mod.destroy();
    assertEqual(calls.length, 0);
  });

  test('cancelPersist verwirft die ausstehende Speicherung', async () => {
    const { mod, data, calls } = await mount({ rows: LARGE });
    data().model.setCell({ r: 0, v: 9 });
    await flush();
    mod.cancelPersist();
    await wait(250);
    assertEqual(calls.length, 0);
  });

  test('history: true mit table() im Schema wird abgelehnt, mode inverse nicht', () => {
    const mk = (history) => createModule({
      descriptor: { id: 'tbl-hist', phase: 'define' },
      Model: own(Doc), view() { return {}; }, history,
    });
    let err = null;
    try { mk(true); } catch (e) { err = e; }
    assertTrue(err !== null && /table\(\) schema needs history mode inverse/.test(err.message));
    mk({ mode: 'inverse' });
  });

  test('flushPersist fragt zuerst die Widgets: eine gemeldete Ansicht wird sofort mitgeschrieben', async () => {
    const { mod, container, data, calls } = await mount();
    // Wie das Raster: eine ausstehende Ansicht, die flushView als Kommando meldet.
    const widget = document.createElement('div');
    widget.setAttribute('x-widget', 'datagrid');
    let pending = true;
    widget._datagrid = { flushView: () => { if (!pending) return false; pending = false; data().model.n = 7; return true; } };
    container.append(widget);
    mod.flushPersist();
    assertEqual(calls.length, 1, 'ohne Entprellung geschrieben');
    assertEqual(calls[0].n, 7);
    mod.flushPersist();
    assertEqual(calls.length, 1, 'nichts mehr ausstehend');
  });

  test('destroy: die ausstehende Ansicht des Widgets landet vor dem Abbau im Stand', async () => {
    const { mod, container, data, calls } = await mount();
    const widget = document.createElement('div');
    widget.setAttribute('x-widget', 'datagrid');
    widget._datagrid = { flushView: () => { data().model.n = 3; return true; } };
    container.append(widget);
    await mod.destroy();
    assertEqual(calls.length, 1);
    assertEqual(calls[0].n, 3);
  });

  test('Projektwechsel: eine beim Abbau gemeldete Ansicht landet nicht im neuen Projekt', async () => {
    const project = { id: 'p1' };
    const { mod, container, data, calls } = await mount({ project });
    const widget = document.createElement('div');
    widget.setAttribute('x-widget', 'datagrid');
    widget._datagrid = { flushView: () => { data().model.n = 5; return true; } };
    container.append(widget);
    project.id = 'p2';
    await mod.destroy();
    assertEqual(calls.length, 0, 'nichts unter dem neuen Projekt');
  });

  test('vor dem Wechsel (_persistAllModuleStates): die ausstehende Ansicht kommt in den Stand des alten Projekts', async () => {
    const project = { id: 'p1', epoch: 1 };
    const { mod, container, data, context, calls } = await mount({ project });
    const widget = document.createElement('div');
    widget.setAttribute('x-widget', 'datagrid');
    let pending = true;
    widget._datagrid = { flushView: () => { if (!pending) return false; pending = false; data().model.n = 9; return true; } };
    container.append(widget);
    context.stateManager.get = (path) => (path === 'phases' ? { define: [{ instanceId: context.instanceId }] } : undefined);
    const ws = Object.assign(Object.create(Workspace.prototype), {
      _stateManager: context.stateManager, _builtFor: project.id, _builtEpoch: project.epoch,
      _instances: new Map([[context.instanceId, mod]]),
    });
    ws._persistAllModuleStates();
    assertEqual(calls.length, 1);
    assertEqual(calls[0].n, 9, 'die gemeldete Ansicht ist im Stand');
  });

  // openInstance (core/instance-handoff.js) writes through `_ui.services.stateManager`.
  // Read through Alpine's proxy it was reactive: the storage adapter then drained its
  // queue through the proxy and IndexedDB refused the proxied states (DataCloneError).
  test('_ui.services hands out the raw services, not reactive proxies', async () => {
    const { data, context } = await mount();
    const { services } = data()._ui;
    assertTrue(services.stateManager === context.stateManager, 'stateManager is the raw object');
    assertTrue(services.eventBus === context.eventBus, 'eventBus is the raw object');
  });

  test('flushPersist ohne Ausstehendes schreibt nichts', async () => {
    const { mod, calls } = await mount();
    mod.flushPersist();
    assertEqual(calls.length, 0);
  });
});
