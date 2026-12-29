/**
 * Beispiel-Lader mit Arbeitsblatt (core/examples-registry.js): Platzhalter-Ersatz.
 */
import { suite, test, assertEqual, assertTrue, assertRejects } from '../test-utils.js';
import { loadExampleViaWorksheet, loadWorksheetExample, provisionInstance, removeProvisionedWorksheet } from '../../js/core/examples-registry.js';
import { defineModel, columnRef, list } from '../../js/core/model.js';

const Schema = defineModel({ fields: { colRef1: columnRef(), colRefsK: list(columnRef({ nullable: false })) } });
const src = (c) => ({ instanceId: '__source__', sheetId: 's1', columnId: c });

/** Projektstand mit Phasen — genug für provisionWorksheet/removeProvisionedWorksheet. */
function fakeStore() {
  const store = { phases: { data: [] } };
  const states = {};
  return {
    get(path) { return path.split('.').reduce((o, k) => o?.[k], store); },
    set(path, v) {
      const keys = path.split('.');
      const last = keys.pop();
      keys.reduce((o, k) => (o[k] ??= {}), store)[last] = v;
    },
    setModuleState(id, s) { states[id] = s; },
    getModuleState(id) { return states[id] ?? null; },
    removeModuleState(id) { delete states[id]; },
  };
}

function fakeModule() {
  let state = null;
  const events = [];
  const mod = {
    _context: {
      instanceId: 'me',
      i18n: { t: (k) => k, getLanguage: () => 'de' },
      notify() {},
      stateManager: fakeStore(),
      eventBus: { emit(name, p) { events.push([name, p]); }, on() {}, off() {} },
    },
    getState() { return state; },
    setState(s) { state = s; },
  };
  return { mod, events, get state() { return state; } };
}

const payload = () => ({ meta: { id: 'x' }, data: {
  colRef1: src('a'), colRefsK: [src('b')],
  sourceWorksheetData: { sheets: [{ id: 's1', name: 'S', state: { columns: [] } }] },
} });

suite('example instance structure writes', () => {
  test('keeps new or existing worksheet entries untouched while the project has a merge conflict', () => {
    const { mod, events } = fakeModule();
    const context = mod._context;
    const sm = context.stateManager;
    const original = sm.get('phases.data');
    const spec = { moduleId: 'worksheet', phase: 'data', state: { title: 'Source' } };
    const id = provisionInstance(context, spec);
    assertEqual(original.length, 0);
    sm.hasProjectConflict = () => true;
    assertEqual(provisionInstance(context, spec), null);
    assertEqual(removeProvisionedWorksheet(context, id), false);
    assertEqual(sm.get('phases.data').length, 1);
    assertEqual(sm.getModuleState(id).title, 'Source');
    assertEqual(events.length, 1);
  });
});

suite('Beispiel-Lader: rewriteRefs aus dem Schema', () => {
  test('loadWorksheetExample ohne rewriteRefs nutzt rewriteColumnRefs', async () => {
    const f = fakeModule();
    await loadWorksheetExample(f.mod, payload(), { Model: Schema });
    assertTrue(typeof f.state.exampleWorksheetId === 'string');
    assertEqual(f.state.colRef1.instanceId, f.state.exampleWorksheetId);
    assertEqual(f.state.colRefsK[0].instanceId, f.state.exampleWorksheetId);
    assertEqual(f.events[0][0], 'module:added');
  });

  test('loadExampleViaWorksheet ohne rewriteRefs nutzt rewriteColumnRefs', async () => {
    const f = fakeModule();
    await loadExampleViaWorksheet(f.mod, payload(), { State: Schema });
    assertEqual(f.state.colRef1.instanceId, f.state.exampleWorksheetId);
    assertEqual(f.state.colRefsK[0].instanceId, f.state.exampleWorksheetId);
  });

  test('altes Model: dreistellige rewriteRefs, Rückgabe zählt', async () => {
    const Old = { fromJSON: () => ({ hasContent: () => false }) };
    const seen = [];
    const f = fakeModule();
    await loadExampleViaWorksheet(f.mod, payload(), {
      State: Old,
      rewriteRefs(data, from, to) { seen.push([from, to]); return { ...data, marked: to }; },
    });
    assertEqual(seen[0][0], '__source__');
    assertEqual(f.state.marked, seen[0][1]);
    const g = fakeModule();
    await loadWorksheetExample(g.mod, payload(), {
      Model: Old,
      rewriteRefs(data, from, to) { return { ...data, marked: to }; },
    });
    assertEqual(typeof g.state.marked, 'string');
  });

  test('altes Model: rewriteRefs ohne Rückgabe behält die veränderten Daten', async () => {
    const Old = { fromJSON: () => ({ hasContent: () => false }) };
    const f = fakeModule();
    await loadWorksheetExample(f.mod, payload(), {
      Model: Old,
      rewriteRefs(data, from, to) { data.marked = to; },
    });
    assertEqual(f.state.marked, f.state.exampleWorksheetId);
  });

  test('altes Model ohne rewriteRefs: Fehler statt stiller Platzhalter', async () => {
    const Old = { fromJSON: () => ({ hasContent: () => false }) };
    const f = fakeModule();
    await assertRejects(() => loadWorksheetExample(f.mod, payload(), { Model: Old }), /rewriteRefs is required/);
  });

  // Das Vorladen des Arbeitsblatt-Codes läuft erst nach `module:added` und
  // asynchron. Rechnete das Modul in setState sofort (msa-typ1, attribute-test,
  // …), las ctx.data `not_loaded` und das Ergebnis blieb leer, bis zur nächsten
  // Eingabe. Beide Lader warten deshalb, bis das neue Arbeitsblatt lesbar ist.
  for (const [name, load] of [
    ['loadExampleViaWorksheet', (m, p) => loadExampleViaWorksheet(m, p, { State: Schema })],
    ['loadWorksheetExample', (m, p) => loadWorksheetExample(m, p, { Model: Schema })],
  ]) {
    test(`${name}: setState erst, wenn das neue Arbeitsblatt lesbar ist`, async () => {
      const f = fakeModule();
      const order = [];
      f.mod._context.instances = {
        async read(id, options) { await Promise.resolve(); order.push(['read', id, options]); return {}; },
      };
      const setState = f.mod.setState;
      f.mod.setState = (s) => { order.push(['setState']); setState(s); };
      await load(f.mod, payload());
      assertEqual(order.map(o => o[0]).join(','), 'read,setState');
      assertEqual(order[0][1], f.state.exampleWorksheetId, 'das angelegte Arbeitsblatt');
    });
  }

  test('kaputter Stand eines Schema-Models: Laden mit Reparatur statt Wurf', async () => {
    const f = fakeModule();
    f.mod.setState({ colRef1: { instanceId: 42 } });
    await loadWorksheetExample(f.mod, payload(), { Model: Schema });
    assertEqual(f.state.colRef1.instanceId, f.state.exampleWorksheetId);
  });
});
