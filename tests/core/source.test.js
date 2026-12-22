/**
 * Leser Source (core/source.js) — im Browser (Alpine).
 */
import Alpine from '../../vendor/alpinejs/csp.js';
import { suite, test, assertEqual, assertThrows } from '../test-utils.js';
import { createSource, registerReader, installWorksheetRevisions } from '../../js/core/source.js';
import { readWorksheetState } from '../helpers/legacy-worksheet-read.js';
import { defineComputedSlots, bindComputed } from '../../js/core/computed.js';
import { worksheetChanged } from '../../js/modules/worksheet/viewmodel/changed.js';

// Mikrotask-Drain statt Timer: kein rAF/Timer eines anderen Tests mischt sich ein.
const flush = async () => { await Promise.resolve(); await Promise.resolve(); };
const frame = () => new Promise((r) => requestAnimationFrame(r));

function fakeBus() {
  const handlers = {};
  return {
    on(ev, fn) { (handlers[ev] ??= []).push(fn); },
    emit(ev, payload) { for (const fn of handlers[ev] ?? []) fn(payload); },
  };
}

function project(states) {
  const sm = { get: (path) => (path === 'phases' ? { data: Object.keys(states).map((instanceId) => ({ instanceId, moduleId: 'worksheet' })) } : undefined) };
  registerReader(sm, (id, o) => readWorksheetState(states[id] ?? null, o));
  return sm;
}

suite('Source', () => {
  test('read ruft touch(instanceId): Effekt rechnet nach worksheet:dataChanged neu', async () => {
    const bus = fakeBus();
    installWorksheetRevisions(bus);
    const states = { ws1: { sheets: [{ id: 's1', state: { rowCount: 1, columns: [{ id: 'c1', values: [1] }] } }] } };
    const src = createSource(project(states));
    let runs = 0;
    const runner = Alpine.effect(() => { src.read('ws1', { sheetId: 's1' }); runs++; });
    assertEqual(runs, 1);
    bus.emit('worksheet:dataChanged', { instanceId: 'ws1' });
    await flush();
    assertEqual(runs, 2);
    Alpine.release(runner);
  });

  test('worksheetChanged: eine Ableitung über src.read ist sofort veraltet und liest neu, vor dem Frame des Ereignisses', async () => {
    const bus = fakeBus();
    installWorksheetRevisions(bus);
    const emitted = [];
    bus.on('worksheet:dataChanged', (p) => emitted.push(p.instanceId));
    const states = { wsSync: { sheets: [{ id: 's1', state: { rowCount: 1, columns: [{ id: 'c1', roleManual: false, values: [1] }] } }] } };
    const src = createSource(project(states));
    const comp = {};
    defineComputedSlots(comp, ['confirmed']);
    const vm = Alpine.reactive(comp);
    const release = bindComputed(Alpine, vm, {
      confirmed() { return src.read('wsSync', { sheetId: 's1' }).columns[0].roleConfirmed; },
    });
    assertEqual(vm.confirmed, false);
    // Wie ein Kommando des Arbeitsblatts: erst der Stand, dann die Meldung.
    states.wsSync.sheets[0].state.columns[0].roleManual = true;
    worksheetChanged('setColumnRole', { instanceId: 'wsSync', eventBus: bus });
    assertEqual(vm._computedCells.confirmed.dirty, true);
    assertEqual(vm.confirmed, true);
    assertEqual(emitted.length, 0, 'das Ereignis kommt erst im nächsten Frame');
    await frame();
    assertEqual(emitted.length, 1, 'genau ein Ereignis nach dem Frame');
    release();
  });

  /** A reader of worksheet `id` next to the worksheet itself; `runs()` counts how often it calculated. @param {string} id */
  function reader(id) {
    const bus = fakeBus();
    installWorksheetRevisions(bus);
    const src = createSource(project({ [id]: { sheets: [{ id: 's1', state: { rowCount: 1, columns: [{ id: 'c1', values: [1] }] } }] } }));
    let runs = 0;
    const runner = Alpine.effect(() => { src.read(id, { sheetId: 's1' }); src.list(); runs++; });
    return { bus, runs: () => runs, change: (name) => worksheetChanged(name, { instanceId: id, eventBus: bus }), release: () => Alpine.release(runner) };
  }

  test('a worksheet command makes its readers calculate once, not again with the event', async () => {
    const r = reader('wsOnce');
    for (let i = 1; i <= 2; i++) {
      r.change('setCells');
      await flush();
      assertEqual(r.runs(), 1 + i, 'at once');
      await frame(); await flush();
      assertEqual(r.runs(), 1 + i, 'after the event');
    }
    r.release();
  });

  test('the event makes readers calculate again if the saved state changed after the command', async () => {
    const r = reader('wsSaved');
    r.change('setCells');
    await flush();
    r.bus.emit('data:changed', 'module:wsSaved');
    await frame(); await flush();
    assertEqual(r.runs(), 3);
    r.release();
  });

  test('the event makes readers calculate again after a state loaded as a whole', async () => {
    const r = reader('wsLoaded');
    r.change(null);
    r.change('setCells');
    await flush();
    await frame(); await flush();
    assertEqual(r.runs(), 3);
    r.release();
  });

  test('worksheetChanged: Ansichtskommandos erhöhen den Zähler nicht', () => {
    const bus = fakeBus();
    installWorksheetRevisions(bus);
    const states = { wsView: { sheets: [{ id: 's1', state: { rowCount: 1, columns: [{ id: 'c1', values: [1] }] } }] } };
    const src = createSource(project(states));
    const comp = {};
    defineComputedSlots(comp, ['rows']);
    const vm = Alpine.reactive(comp);
    const release = bindComputed(Alpine, vm, { rows() { return src.read('wsView', { sheetId: 's1' }).rowCount; } });
    assertEqual(vm.rows, 1);
    worksheetChanged('switchSheet', { instanceId: 'wsView', eventBus: bus });
    assertEqual(vm._computedCells.rows.dirty, false);
    release();
  });

  test("list hängt an '#list': module:added rechnet neu", async () => {
    const bus = fakeBus();
    installWorksheetRevisions(bus);
    const src = createSource(project({ ws1: null }));
    let runs = 0;
    const runner = Alpine.effect(() => { src.list(); runs++; });
    bus.emit('module:added', { moduleId: 'worksheet' });
    await flush();
    assertEqual(runs, 2);
    Alpine.release(runner);
  });

  test('list({ modules }): only the named modules, recomputes when one of them is added or removed, not for others', async () => {
    const bus = fakeBus();
    installWorksheetRevisions(bus);
    const phases = { define: [{ instanceId: 't1', moduleId: 'voc-ctx-tree' }, { instanceId: 'k1', moduleId: 'kano' }] };
    const sm = { get: (path) => (path === 'phases' ? phases : undefined) };
    registerReader(sm, () => ({}));
    const src = createSource(sm);
    let ids = [];
    let runs = 0;
    let all = 0;
    const r1 = Alpine.effect(() => { ids = src.list({ modules: ['kano'] }).map((i) => i.instanceId); runs++; });
    const r2 = Alpine.effect(() => { src.list(); all++; });
    assertEqual(ids.join(), 'k1');
    phases.define.push({ instanceId: 'k2', moduleId: 'kano' });
    bus.emit('module:added', { moduleId: 'kano', instanceId: 'k2' });
    await flush();
    assertEqual(ids.join(), 'k1,k2');
    assertEqual(all, 1);
    bus.emit('module:added', { moduleId: 'histogram', instanceId: 'h1' });
    await flush();
    assertEqual(runs, 2);
    phases.define.pop();
    bus.emit('module:removed', { moduleId: 'kano', instanceId: 'k2' });
    await flush();
    assertEqual(ids.join(), 'k1');
    Alpine.release(r1);
    Alpine.release(r2);
  });

  test('data:changed module:<id>: Leser einer anderen Instanz lesen neu, Spaltenlisten nicht', async () => {
    const bus = fakeBus();
    installWorksheetRevisions(bus);
    const states = { own1: { v: 1 } };
    const sm = { get: (path) => (path === 'phases' ? { improve: [{ instanceId: 'own1', moduleId: 'regression' }] } : undefined) };
    registerReader(sm, (id) => ({ ...states[id] }));
    const src = createSource(sm);
    let reads = 0;
    let lists = 0;
    const r1 = Alpine.effect(() => { src.read('own1'); reads++; });
    const r2 = Alpine.effect(() => { src.list(); lists++; });
    bus.emit('data:changed', 'module:own1');
    await flush();
    assertEqual(reads, 2);
    assertEqual(lists, 1);
    bus.emit('data:changed', 'module:own1:removed');
    bus.emit('data:changed', 'chartEdits');
    await flush();
    assertEqual(reads, 2);
    Alpine.release(r1);
    Alpine.release(r2);
  });

  test('data:changed eines Arbeitsblatts erhöht den Zähler nicht ein zweites Mal', async () => {
    const bus = fakeBus();
    installWorksheetRevisions(bus);
    const states = { wsSave: { sheets: [{ id: 's1', state: { rowCount: 1, columns: [{ id: 'c1', values: [1] }] } }] } };
    const src = createSource(project(states));
    let runs = 0;
    const runner = Alpine.effect(() => { src.read('wsSave', { sheetId: 's1' }); runs++; });
    bus.emit('worksheet:dataChanged', { instanceId: 'wsSave' });
    await flush();
    assertEqual(runs, 2);
    bus.emit('data:changed', 'module:wsSave');
    await flush();
    assertEqual(runs, 2);
    Alpine.release(runner);
  });

  test('data:changed eines Arbeitsblatts vor seinem ersten Ereignis (neu geladen) erhöht den Zähler nicht', async () => {
    const bus = fakeBus();
    installWorksheetRevisions(bus, { isWorksheet: (id) => id === 'wsFresh' });
    const states = { wsFresh: { sheets: [{ id: 's1', state: { rowCount: 1, columns: [{ id: 'c1', values: [1] }] } }] } };
    const src = createSource(project(states));
    let runs = 0;
    const runner = Alpine.effect(() => { src.read('wsFresh', { sheetId: 's1' }); runs++; });
    bus.emit('data:changed', 'module:wsFresh');
    await flush();
    assertEqual(runs, 1);
    Alpine.release(runner);
  });

  test('ensureLoaded: ein frisch geladenes Modul lässt die Leser seiner Instanz neu lesen', async () => {
    let loaded = false;
    const sm = { get: (path) => (path === 'phases' ? { improve: [{ instanceId: 'lazy1', moduleId: 'regression' }] } : undefined) };
    registerReader(sm, () => {
      if (!loaded) throw Object.assign(new Error('not_loaded: lazy1'), { code: 'not_loaded' });
      return { ok: true };
    }, async () => { if (loaded) return false; loaded = true; return true; });
    const src = createSource(sm);
    let seen = null;
    const runner = Alpine.effect(() => { try { seen = src.read('lazy1'); } catch (e) { seen = e.code; } });
    assertEqual(seen, 'not_loaded');
    assertEqual(await src.ensureLoaded('lazy1'), true);
    await flush();
    assertEqual(seen?.ok, true);
    assertEqual(await src.ensureLoaded('lazy1'), false);
    Alpine.release(runner);
  });

  test('list nennt die Instanzen des Projekts', () => {
    const src = createSource(project({ ws1: null, ws2: null }));
    assertEqual(src.list().map((i) => i.instanceId).join(), 'ws1,ws2');
  });

  test('createSource ohne registrierten Leser wirft', () => {
    assertThrows(() => createSource({ get: () => ({}) }), /reader not registered/);
  });
});
