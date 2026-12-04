/**
 * Background updates of linked tables (core/table-link/link-sync.js and
 * evaluate.js) against the real worksheet model on stored states.
 */
import { suite, test, assertEqual, assertDeepEqual } from '../test-utils.js';
import { defineModel, number, command } from '../../js/core/model.js';
import { registerReader } from '../../js/core/source-reader.js';
import { WorksheetModel } from '../../js/modules/worksheet/domain/model.js';
import { readWorksheetStored } from '../../js/modules/worksheet/domain/read.js';
import { linkMeta, readLink } from '../../js/core/table-link/link-meta.js';
import { installTableLinks } from '../../js/core/table-link/link-sync.js';
import { fakeKernelSurface } from '../helpers/kernel-surface.js';

const REF = { id: 'l1', source: 'src', table: 'stats', params: {}, lang: 'de' };

/** A source whose value is its own number plus the first cell of worksheet `raw`. */
const Source = defineModel({
  version: '1.0',
  fields: { n: number({ default: 1 }) },
  derived: {
    total(src) { return this.n + (src.read('raw', { columns: ['x'] }).columns[0].values[0] ?? 0); },
  },
  commands: { setN: command({ params: { n: number() }, run({ n }) { this.n = n; } }) },
});

const sheetState = (column) => WorksheetModel.fromJSON({
  _schema: { version: '1.0' },
  sheets: [{
    id: 's1', name: 'S', formulas: {}, data: { rowCount: 1, columns: [[0]] },
    columns: [{ name: 'X', shortName: 'C1', type: 'numeric', unit: null, role: 'continuous', roleManual: false, format: {}, meta: null, ...column }],
  }],
  sheetCounter: 1, activeSheetId: 's1', gridView: {},
}).toJSON();

const stats = ({ model, d, t }) => ({
  title: 'T', columns: [{ key: 'v', label: t('label'), type: 'numeric' }], rows: [[d('total')]], model,
});

function setup({ linked = true, table = stats, completed = false, loads = {} } = {}) {
  const w = {
    completed, project: 'p1', evaluations: 0, histories: [], langs: [], handlers: {}, table, fail: false,
    sources: { src: Source.fromJSON({ _schema: { version: '1.0' }, n: 1 }) },
    state: { phases: { data: [
      { instanceId: 'raw', moduleId: 'worksheet' }, { instanceId: 'out', moduleId: 'worksheet' },
      { instanceId: 'src', moduleId: 'source' }, { instanceId: 'other', moduleId: 'source' },
    ] } },
    modules: new Map([
      ['raw', sheetState({ id: 'x' })],
      ['out', sheetState({ id: 'y', meta: linked ? linkMeta(REF, 'v', 'Source', 'ok') : null })],
    ]),
  };
  const eventBus = {
    on: (name, fn) => { (w.handlers[name] ??= []).push(fn); },
    off: (name, fn) => { w.handlers[name] = (w.handlers[name] ?? []).filter((f) => f !== fn); },
    emit: (name, payload) => { (w.handlers[name] ?? []).forEach((fn) => fn(payload)); },
  };
  const stateManager = {
    get: (p) => (p === 'phases' ? w.state.phases : undefined),
    isCompleted: () => w.completed,
    getActiveProjectId: () => w.project,
  };
  registerReader(stateManager, (id, options) => {
    if (!w.modules.has(id)) throw Object.assign(new Error('unknown_instance'), { code: 'unknown_instance' });
    if (loads[id] === false) throw Object.assign(new Error('not_loaded'), { code: 'not_loaded' });
    return readWorksheetStored(w.modules.get(id), options);
  }, async (id) => { const fresh = loads[id] === false; loads[id] = true; return fresh; });
  const surface = fakeKernelSurface({ state: w.state, modules: w.modules, isCompleted: () => w.completed });
  const services = {
    eventBus, stateManager,
    moduleRegistry: {
      loadTables: async () => {
        if (w.fail) throw new Error('offline');
        return { stats: (c) => { w.evaluations++; return w.table(c); } };
      },
    },
    moduleResources: { loadTexts: async (_id, lang) => { w.langs.push(lang); } },
    i18n: { loadLanguage: async () => {}, tf: (_prefix, lang) => (key) => `${key}:${lang}` },
    instances: {
      list: ({ modules } = {}) => w.state.phases.data.filter((i) => !modules || modules.includes(i.moduleId)).map((i) => ({ title: '', ...i })),
      withModel: async (id, fn) => fn(w.sources[id]),
    },
    workspace: {
      restartHistory: (id) => w.histories.push(id),
      async interactAsKernel(stack, source) {
        const out = await surface.interactAsKernel(stack, source);
        eventBus.emit('worksheet:dataChanged', { instanceId: stack[0].instance });
        return out;
      },
    },
  };
  const sync = installTableLinks(services, { debounce: 0 });
  return Object.assign(w, {
    sync, surface, emit: eventBus.emit,
    value: () => readWorksheetStored(w.modules.get('out'), { columns: ['y'] }).columns[0].values[0],
    link: () => readLink(readWorksheetStored(w.modules.get('out'), {}).columns[0]),
    setRaw(x) {
      const m = WorksheetModel.fromJSON(w.modules.get('raw'));
      m.setCells({ sheetId: 's1', columnId: 'x', startRow: 0, values: [x] });
      w.modules.set('raw', m.toJSON());
      eventBus.emit('worksheet:dataChanged', { instanceId: 'raw' });
    },
  });
}

suite('table-link sync', () => {
  test('compares every link once at the start; equal links write nothing', async () => {
    const w = setup();
    await w.sync.idle();
    assertEqual(w.value(), 1);
    const writes = w.surface.stacks.length;
    w.emit('project:rehydrated', {});
    await w.sync.idle();
    assertEqual(w.surface.stacks.length, writes);
    assertEqual(w.evaluations, 2);
  });

  test('updates after a change of the source and of a worksheet it reads', async () => {
    const w = setup();
    await w.sync.idle();
    w.sources.src.setN({ n: 5 });
    w.emit('data:changed', 'module:src');
    await w.sync.idle();
    assertEqual(w.value(), 5);
    w.setRaw(10);
    await w.sync.idle();
    assertEqual(w.value(), 15);
  });

  test('an unrelated change evaluates nothing', async () => {
    const w = setup();
    await w.sync.idle();
    const before = w.evaluations;
    w.emit('data:changed', 'module:other');
    w.emit('data:changed', 'settings.x');
    await w.sync.idle();
    assertEqual(w.evaluations, before);
  });

  test('a project without links loads no source code', async () => {
    const w = setup({ linked: false });
    w.emit('data:changed', 'module:src');
    await w.sync.idle();
    assertEqual(w.evaluations, 0);
    assertDeepEqual(w.langs, []);
  });

  test('a pending update is dropped when the project changes', async () => {
    const w = setup();
    await w.sync.idle();
    const writes = w.surface.stacks.length;
    w.table = (c) => { w.project = 'p2'; return stats(c); };
    w.sources.src.setN({ n: 9 });
    w.emit('data:changed', 'module:src');
    await w.sync.settled();
    assertEqual(w.surface.stacks.length, writes);
    w.sync.uninstall();
  });

  test('a table that throws or has no result empties the cells', async () => {
    const w = setup();
    await w.sync.idle();
    w.table = () => null;
    w.emit('data:changed', 'module:src');
    await w.sync.idle();
    assertEqual(w.value(), null);
    w.table = stats;
    w.emit('data:changed', 'module:src');
    await w.sync.idle();
    assertEqual(w.value(), 1);
    w.table = () => { throw new Error('boom'); };
    w.emit('data:changed', 'module:src');
    await w.sync.idle();
    assertEqual(w.value(), null);
  });

  test('code that does not load keeps the values and retries with the next change', async () => {
    const w = setup();
    await w.sync.idle();
    w.fail = true;
    w.sources.src.setN({ n: 7 });
    w.emit('data:changed', 'module:src');
    await w.sync.idle();
    assertEqual(w.value(), 1);
    w.fail = false;
    w.emit('data:changed', 'module:other');
    await w.sync.idle();
    assertEqual(w.value(), 7);
  });

  test('a worksheet the source reads is loaded first, the values never flash empty', async () => {
    const w = setup({ loads: { raw: false } });
    await w.sync.idle();
    assertEqual(w.value(), 1);
    assertEqual(w.surface.stacks.length, 1);
  });

  test('a removed source keeps the values and says so', async () => {
    const w = setup();
    await w.sync.idle();
    w.state.phases.data = w.state.phases.data.filter((i) => i.instanceId !== 'src');
    w.emit('module:removed', { instanceId: 'src', moduleId: 'source' });
    await w.sync.idle();
    assertEqual(w.value(), 1);
    assertEqual(w.link().state, 'missing');
  });

  test('texts come in the language of the link', async () => {
    const w = setup({ table: ({ t }) => ({ title: 'T', columns: [{ key: 'v', label: 'L', type: 'text' }], rows: [[t('word')]] }) });
    await w.sync.idle();
    assertEqual(w.value(), 'word:de');
    assertDeepEqual([...new Set(w.langs)], ['de']);
  });

  test('a circular link stops, says so, and resumes with the next user change', async () => {
    // The table reads the cell it feeds and adds one: it never settles.
    const circular = ({ src }) => {
      const now = src.read('out', { columns: ['y'] }).columns[0].values[0] ?? 0;
      return { title: 'T', columns: [{ key: 'v', label: 'L', type: 'numeric' }], rows: [[now + 1]] };
    };
    const w = setup({ table: circular });
    await w.sync.idle();
    assertEqual(w.link().state, 'loop');
    assertEqual(w.value(), 6, 'the first update and 5 caused by own writes');
    w.table = () => ({ title: 'T', columns: [{ key: 'v', label: 'L', type: 'numeric' }], rows: [[42]] });
    w.emit('data:changed', 'module:src');
    await w.sync.idle();
    assertEqual(w.link().state, 'ok');
    assertEqual(w.value(), 42);
  });

  test('a link that reads another linked table follows every user change', async () => {
    const w = setup();
    await w.sync.idle();
    w.sources.other = Source.fromJSON({ _schema: { version: '1.0' }, n: 1 });
    w.modules.set('out2', sheetState({ id: 'z', meta: linkMeta({ ...REF, id: 'l2', source: 'other', params: { twice: true } }, 'v', 'Other', 'ok') }));
    w.state.phases.data.push({ instanceId: 'out2', moduleId: 'worksheet' });
    w.table = (c) => (c.params.twice
      ? { title: 'T', columns: [{ key: 'v', label: 'L', type: 'numeric' }], rows: [[c.src.read('out', { columns: ['y'] }).columns[0].values[0] * 2]] }
      : stats(c));
    w.emit('module:added', { instanceId: 'out2', moduleId: 'worksheet' });
    await w.sync.idle();
    const second = () => readWorksheetStored(w.modules.get('out2'), { columns: ['z'] }).columns[0];
    for (let i = 1; i <= 8; i++) {
      w.setRaw(i * 10);
      await w.sync.idle();
      assertEqual(w.value(), i * 10 + 1);
      assertEqual(second().values[0], (i * 10 + 1) * 2, `change ${i}`);
      assertEqual(readLink(second()).state, 'ok');
    }
  });

  test('a link restored by undo catches up with its source', async () => {
    const w = setup();
    await w.sync.idle();
    const linked = w.modules.get('out');
    const store = async (state) => {
      w.modules.set('out', state);
      w.emit('worksheet:dataChanged', { instanceId: 'out' });
      await w.sync.idle();
    };
    await store(sheetState({ id: 'y' }));
    w.sources.src.setN({ n: 8 });
    w.emit('data:changed', 'module:src');
    await w.sync.idle();
    await store(linked);
    assertEqual(w.value(), 8);
  });

  test('a source change just before completing reaches the link after reopening', async () => {
    const w = setup();
    await w.sync.idle();
    w.sources.src.setN({ n: 6 });
    w.emit('data:changed', 'module:src');
    w.completed = true;
    w.emit('project:status-changed');
    await w.sync.idle();
    assertEqual(w.value(), 1);
    w.completed = false;
    w.emit('project:status-changed');
    await w.sync.idle();
    assertEqual(w.value(), 6);
  });

  test('a completed project is never written', async () => {
    const w = setup({ completed: true });
    await w.sync.idle();
    assertEqual(w.surface.stacks.length, 0);
  });

  test('an update restarts the history of its worksheet only', async () => {
    const w = setup();
    await w.sync.idle();
    assertDeepEqual(w.histories, ['out']);
  });
});
