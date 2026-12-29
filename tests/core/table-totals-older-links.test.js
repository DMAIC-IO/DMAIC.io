/**
 * Projects of 2.15.0 and older: their links do not name the total rows. The
 * charts leave them out all the same, and opening the project stores nothing.
 * The project and the numbers in `before` were written by the code of 2.15.0:
 * a Pareto chart (6, 3, 1), its table linked into a sheet, and a Pareto and a
 * bar chart on the linked columns.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../test-utils.js';
import { registerReader, createSource } from '../../js/core/source-reader.js';
import { derivedReader } from '../../js/core/derived.js';
import { installTableLinks, linksIn } from '../../js/core/table-link/link-sync.js';
import { forgetTotals, linkTotals } from '../../js/core/table-link/link-meta.js';
import { readWorksheetStored } from '../../js/modules/worksheet/domain/read.js';
import { State as Pareto } from '../../js/modules/pareto/domain/model.js';
import { State as Bar } from '../../js/modules/bar/domain/model.js';
import paretoTables from '../../js/modules/pareto/domain/tables.js';
import { fakeKernelSurface } from '../helpers/kernel-surface.js';

const PROJECT = await (await fetch(new URL('../fixtures/table-link/linked-totals-2.15.0.json', import.meta.url))).json();
const MODELS = { p1: Pareto, p2: Pareto, b2: Bar };
const TEXTS = { statTotal: 'Summe', name: 'Pareto' };

function open({ completed = false, change = (/** @type {any} */ _) => {} } = {}) {
  forgetTotals();
  const project = structuredClone(PROJECT);
  change(project);
  const w = { completed, project: 'p', events: [], restarts: 0, modules: new Map(Object.entries(project.modules)), state: { phases: project.phases } };
  /** @type {Record<string, Function[]>} */
  const handlers = {};
  const eventBus = {
    on: (name, fn) => { (handlers[name] ??= []).push(fn); },
    off: () => {},
    emit: (name, payload) => { w.events.push([name, payload]); (handlers[name] ?? []).forEach((fn) => fn(payload)); },
  };
  const stateManager = { get: (p) => (p === 'phases' ? w.state.phases : undefined), isCompleted: () => w.completed, getActiveProjectId: () => w.project };
  registerReader(stateManager, (id, options) => {
    if (!w.modules.has(id)) throw Object.assign(new Error('unknown_instance'), { code: 'unknown_instance' });
    return readWorksheetStored(w.modules.get(id), options);
  }, async () => false);
  const surface = fakeKernelSurface({ state: w.state, modules: w.modules, isCompleted: () => w.completed });
  const t = (key) => TEXTS[key] ?? key;
  const src = createSource(stateManager);
  const list = ({ modules } = {}) => w.state.phases.analyze.filter((i) => !modules || modules.includes(i.moduleId)).map((i) => ({ title: '', ...i }));
  const sync = installTableLinks({
    eventBus, stateManager,
    moduleRegistry: { loadTables: async () => paretoTables },
    moduleResources: { loadTexts: async () => {} },
    i18n: { loadLanguage: async () => {}, tf: () => t },
    instances: { list, withModel: async (id, fn) => fn(MODELS[id].fromJSON(w.modules.get(id))) },
    workspace: {
      restartHistory: () => { w.restarts++; },
      async interactAsKernel(stack, source) {
        const out = await surface.interactAsKernel(stack, source);
        eventBus.emit('worksheet:dataChanged', { instanceId: stack[0].instance });
        return out;
      },
    },
  }, { debounce: 0 });
  return Object.assign(w, {
    sync, surface, eventBus, stateManager, src,
    stats: (id) => derivedReader(MODELS[id].fromJSON(w.modules.get(id)), src, t)('stats'),
    totals: () => readWorksheetStored(w.modules.get('linked'), {}).columns.map(linkTotals),
  });
}

const AFTER = {
  p2: { rows: [{ name: 'Scratch', value: 6, cumPct: 60 }, { name: 'Crack', value: 3, cumPct: 90 }, { name: 'Other', value: 1, cumPct: 100 }], total: 10 },
  b2: { categories: ['Scratch', 'Crack', 'Other'], groups: [{ name: 'statSum', values: [6, 3, 1] }], total: null },
};

suite('total rows in projects of 2.15.0', () => {
  test('Pareto: shares and order without the total; bar: no bar for it', async () => {
    const w = open();
    assertDeepEqual(w.stats('p2'), PROJECT.before.p2, 'as 2.15.0 showed it, until the source was evaluated');
    await w.sync.idle();
    assertEqual(PROJECT.before.p2.rows[0].name, 'Summe');
    assertDeepEqual(PROJECT.before.p2.rows.map((r) => r.cumPct), [50, 80, 95, 100]);
    assertDeepEqual(w.stats('p2'), AFTER.p2);
    assertDeepEqual(w.stats('b2'), AFTER.b2);
  });

  test('opening stores nothing and tells the readers of the sheet once', async () => {
    const w = open();
    await w.sync.idle();
    assertEqual(w.surface.stacks.length + w.restarts, 0);
    assertDeepEqual(Object.fromEntries(w.modules), PROJECT.modules);
    assertDeepEqual(w.events, [['worksheet:dataChanged', { instanceId: 'linked', reason: 'link-totals' }]]);
  });

  test('a completed project shows the same and is not written', async () => {
    const w = open({ completed: true });
    await w.sync.idle();
    assertDeepEqual(w.stats('p2'), AFTER.p2);
    assertEqual(w.surface.stacks.length, 0);
  });

  test('a completed project whose cells differ from the table of today keeps every row', async () => {
    const w = open({ completed: true, change: (p) => { p.modules.raw.sheets[0].data.columns[1][0] = 7; } });
    await w.sync.idle();
    assertDeepEqual(w.stats('p2'), PROJECT.before.p2);
  });

  test('a source that was gone before leaves every row: the place of the total is unknown', async () => {
    const w = open({ change: (p) => { p.phases.analyze = p.phases.analyze.filter((i) => i.instanceId !== 'p1'); } });
    await w.sync.idle();
    assertDeepEqual(w.stats('p2'), PROJECT.before.p2);
    assertDeepEqual(w.totals(), [[], [], []]);
  });

  test('a new category moves the total; the columns follow', async () => {
    const w = open();
    await w.sync.idle();
    const raw = w.modules.get('raw').sheets[0].data;
    raw.rowCount = 4; raw.columns = [['Scratch', 'Crack', 'Other', 'Dent'], [6, 3, 1, 10]]; delete raw.rowIds;
    w.eventBus.emit('worksheet:dataChanged', { instanceId: 'raw' });
    await w.sync.idle();
    assertDeepEqual(w.totals(), [[4], [4], [4]]);
    assertDeepEqual(w.stats('b2').categories, ['Dent', 'Scratch', 'Crack', 'Other']);
  });

  test('once the source is gone, the sheet itself names the total', async () => {
    const w = open();
    await w.sync.idle();
    w.state.phases.analyze = w.state.phases.analyze.filter((i) => i.instanceId !== 'p1');
    w.eventBus.emit('module:removed', { instanceId: 'p1' });
    await w.sync.idle();
    forgetTotals();
    assertDeepEqual(w.totals(), [[3], [3], [3]]);
    assertDeepEqual(w.stats('p2'), AFTER.p2);
    assertTrue(linksIn(w.stateManager, 'linked').every((l) => !l.unmarked));
  });
});
