/**
 * createModule({ history }) — Verlauf je Modulinstanz im Kern.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../test-utils.js';
import Alpine from '../../vendor/alpinejs/csp.js';
import { registerCommandDirectives } from '../../js/core/command-directives.js';
import { registerFieldDirective } from '../../js/core/field-directive.js';
import { createModule } from '../../js/core/template-module.js';
import { defineModel, command, text, number, boolean, list, object, index, recordInverse, table, markTableChanged, datasets, columnRef } from '../../js/core/model.js';
import { deepFreeze } from '../../js/core/deep-freeze.js';
import { beginDetachedGroup, endDetachedGroup } from '../../js/core/detached-history.js';
import { createInstances } from '../../js/core/instances.js';
import { Workspace } from '../../js/ui/workspace.js';
import { makeRevisionedInstances } from '../helpers/instances-setup.js';
import { createProjectMerge } from '../../js/core/project-merge/coordinator.js';
import { uid } from '../../js/core/uid.js';

/** A Model of its own per module: `createModule` names the Model after the module id. */
const own = (M) => class extends M {};

const Doc = defineModel({
  fields: { name: text({ default: '' }), n: number({ default: 0 }) },
  commands: { inc: command({ params: {}, run() { this.n += 1; } }) },
});

let seq = 0;
const stored = {};
const busListeners = [];

function fakeContext(instanceId) {
  return {
    instanceId,
    stateManager: {
      getModuleState: (id) => deepFreeze(stored[id] ?? { name: 'start', n: 0 }),
      setModuleState: (id, s) => { stored[id] = JSON.parse(JSON.stringify(s)); },
      getProjectCycle: () => 'dmaic',
      get: () => undefined,
    },
    i18n: { t: (k) => k, tf: () => (k) => k, getLanguage: () => 'de' },
    eventBus: { on: (n, f) => busListeners.push([n, f]), off: () => {}, emit: () => {} },
    notify: () => {},
    dialog: { confirm: async () => true },
    theme: 'light',
    language: 'de',
  };
}

// Alpine.nextTick wartet auf einen setTimeout: zwei Takte abwarten.
const flush = async () => { await new Promise((r) => setTimeout(r, 0)); await new Promise((r) => setTimeout(r, 0)); };
const mounted = [];

const Vals = defineModel({
  fields: { vals: list(number(), { default: () => [0, 0, 0] }) },
  commands: {
    set: command({
      params: { i: index('vals', { existing: true }), v: number() },
      run({ i, v }) {
        recordInverse(this, { type: 'set', i, v: this.vals[i] });
        const next = [...this.vals];
        next[i] = v;
        this.vals = next;
      },
    }),
  },
});

// Umkehrungen, die werfen: `bad` -> explode; `trap` -> trap2, dessen Umkehrung explode ist.
const Faulty = defineModel({
  fields: { vals: list(number(), { default: () => [0, 0, 0] }) },
  commands: {
    set: Vals.schema.commands.set,
    explode: command({ params: {}, run() { throw new Error('boom'); } }),
    bad: command({ params: {}, run() { recordInverse(this, { type: 'explode' }); this.vals = [...this.vals.slice(0, 2), 9]; } }),
    trap2: command({ params: {}, run() { recordInverse(this, { type: 'explode' }); } }),
    trap: command({ params: {}, run() { recordInverse(this, { type: 'trap2' }); this.vals = [7, ...this.vals.slice(1)]; } }),
  },
});

async function mount(history, { Model = Doc, html = '<input class="f" x-model="model.name"><span x-text="model.n"></span>', initial, base = {}, beforeOpen } = {}) {
  if (!Alpine.version) Alpine.start();
  const id = `hist-test-${++seq}`;
  const key = `js/modules/${id}/resources/view.html`;
  const tpl = document.createElement('template');
  tpl.setAttribute('data-tpl', key);
  const comp = `histTest${seq}`;
  tpl.innerHTML = `<div x-data="${comp}">${html}</div>`;
  document.body.append(tpl);
  const mod = createModule({
    descriptor: { id, phase: 'define' },
    Model: own(Model),
    view() { return {}; },
    ...(history === undefined ? {} : { history }),
    ...base,
  });
  const container = document.createElement('div');
  document.body.append(container);
  mounted.push(container, tpl);
  const context = fakeContext(`h${seq}`);
  if (initial) stored[context.instanceId] = initial;
  await beforeOpen?.({ mod, context });
  await mod.init(container, context);
  // The workspace restores the saved state once more after `init`.
  if (beforeOpen && !context.modelRecord) mod.setState(context.stateManager.getModuleState(context.instanceId));
  await flush();
  const data = () => Alpine.$data(container.querySelector('[x-data]'));
  return { mod, container, context, data };
}

suite('workspace model ownership', () => {
  test('a deferred History conflict stays with the mounted view that initiated it', async () => {
    let fixture;
    const { mod, container, context, data } = await mount(true, { beforeOpen: async ({ mod, context }) => {
      fixture = await makeRevisionedInstances({ module: mod, moduleId: mod.Model.moduleName,
        states: { d1: new mod.Model().toJSON() } });
      context.instanceId = 'd1';
      context.stateManager = fixture.stateManager;
      context.eventBus = fixture.bus;
      context.modelRecord = await fixture.instances.ensureModel('d1');
    } });
    const { adapter, stateManager, projectId, incarnation, instances } = fixture;
    const record = context.modelRecord;
    data().model.n = 1;
    await flush();
    await stateManager.flushNow();
    const base = stateManager.getConfirmedInstance('d1');
    const remote = { ...base.value, n: 9 };
    const receipt = await adapter.commitProject({ projectId, incarnation, operationId: uid(),
      instances: [{ instanceId: 'd1', expectedRevision: base.revision, value: remote }] });
    assertEqual(receipt.status, 'committed');
    const handoffs = [];
    stateManager.setProjectMerge({ onStoreChange: async () => {}, resolveInteractive: async intent => { handoffs.push(intent); } });
    const stage = stateManager.stageHistoryStep.bind(stateManager);
    stateManager.stageHistoryStep = (...args) => {
      void stateManager._revisioned.flush(false);
      return stage(...args);
    };
    assertEqual(await mod.historyStep('undo'), false);
    assertEqual(handoffs.length, 0);
    assertEqual(data().model.n, 9);
    assertEqual(mod.historyCan('undo'), false, 'the remote base retired the old cursor');
    const deferred = stateManager.getInteractiveIntent(projectId, 'd1');
    assertEqual(deferred.kind, 'undo', 'the original view still owns the deferred intent');
    assertEqual(deferred.local.n, 0);

    const originalView = record.captureHistoryInput;
    await mod.destroy();
    await mod.init(container, context);
    await flush();
    assertEqual(await instances.ensureModel('d1'), record);
    assertTrue(record.captureHistoryInput !== originalView);
    await stateManager.flushNow();
    assertEqual(handoffs.length, 0, 'the replacement view does not hand off the previous view’s Undo');
    assertEqual(stateManager.getInteractiveIntent(projectId, 'd1'), null);
    assertEqual(stateManager.getAgentDraft('d1'), undefined);
    assertEqual(data().model.n, 9);
    assertEqual(stateManager.getConfirmedInstance('d1').value.n, 9);
    assertEqual(mod.historyCan('redo'), false);

    data().model.n = 10;
    await flush();
    await stateManager.flushNow();
    assertEqual(stateManager.getConfirmedInstance('d1').value.n, 10);
    assertEqual(mod.historyCan('undo'), true);
  });

  test('a Merge receipt keeps a mounted input that its persist watch has yet to flush', async () => {
    let fixture;
    const { data, context } = await mount(true, { beforeOpen: async ({ mod, context }) => {
      fixture = await makeRevisionedInstances({ module: mod, moduleId: mod.Model.moduleName,
        states: { d1: new mod.Model().toJSON() } });
      context.instanceId = 'd1';
      context.stateManager = fixture.stateManager;
      context.eventBus = fixture.bus;
      context.modelRecord = await fixture.instances.ensureModel('d1');
    } });
    const { stateManager, adapter, instances, projectId, incarnation } = fixture;
    stateManager._scheduleFlush = () => {};
    data().model.n = 1;
    await flush();
    const intent = stateManager.getInteractiveIntent(projectId, 'd1');
    const after = { ...intent.local, name: 'merge result' };
    const receipt = await adapter.commitProject({ projectId, incarnation, operationId: uid(),
      instances: [{ instanceId: 'd1', expectedRevision: intent.base.revision, value: after }] });
    assertEqual(receipt.status, 'committed');
    data().model.n = 2;
    assertEqual(stateManager.getModuleState('d1').n, 1, 'the new mounted input is still pending');
    assertEqual(instances.publishCommitted({ ...intent, intent, record: context.modelRecord, epoch: context.modelRecord.epoch,
      before: intent.base.value, after, beforeRevision: intent.base.revision, revision: receipt.instanceRevisions.get('d1'),
      history: { kind: 'snapshot' } }), true);
    assertEqual(data().model.n, 2);
    assertEqual(stateManager.getModuleState('d1').n, 2);
    assertEqual(stateManager.getConfirmedInstance('d1').value.name, 'merge result');
    assertEqual(stateManager.getInteractiveIntent(projectId, 'd1').local.n, 2);
  });

  test('a mounted capture keeps the rebased draft and takes only later input after a superseded receipt', async () => {
    const RangeModel = defineModel({
      fields: { lower: number(), upper: number({ default: 10 }), note: text(), storedNote: text() },
      invariants: { range: { fields: ['upper', 'lower'], test: model => model.lower <= model.upper } },
    });
    let fixture;
    const { mod, data } = await mount(true, {
      Model: RangeModel,
      html: '<span x-text="model.lower"></span>',
      beforeOpen: async ({ mod, context }) => {
        fixture = await makeRevisionedInstances({ module: mod, moduleId: mod.Model.moduleName,
          states: { d1: new mod.Model().toJSON() } });
        context.instanceId = 'd1';
        context.stateManager = fixture.stateManager;
        context.eventBus = fixture.bus;
        context.modelRecord = await fixture.instances.ensureModel('d1');
      },
    });
    const { stateManager, instances, adapter, bus, projectId, incarnation, moduleRegistry } = fixture;
    const merge = createProjectMerge({ stateManager, instances, moduleRegistry, eventBus: bus });
    stateManager.setProjectMerge(merge);
    stateManager._scheduleFlush = () => {};

    const workspace = Object.assign(Object.create(Workspace.prototype), {
      _stateManager: stateManager, _builtFor: projectId, _builtEpoch: stateManager.getProjectEpoch(),
      _instances: new Map([['d1', mod]]),
    });
    data().model.lower = 3;
    await flush();
    assertEqual(stateManager.getInteractiveIntent(projectId, 'd1').local.lower, 3);

    const write = adapter.commitProject.bind(adapter);
    async function foreignWrite(patch) {
      const current = (await adapter.readRevisionedProject(projectId)).instances.get('d1');
      return write({ projectId, incarnation, operationId: uid(),
        instances: [{ instanceId: 'd1', expectedRevision: current.revision, value: { ...current.value, ...patch } }] });
    }
    assertEqual((await foreignWrite({ upper: 8 })).status, 'committed');

    const entered = Promise.withResolvers();
    const hold = Promise.withResolvers();
    const requests = [];
    let receiptRevision, repeated;
    adapter.commitProject = async (request, guard) => {
      requests.push(request);
      const receipt = await write(request, guard);
      if (requests.length === 1) {
        receiptRevision = receipt.instanceRevisions?.get('d1');
        entered.resolve(receipt);
        await hold.promise;
      }
      return receipt;
    };
    const unregister = stateManager.registerPendingWork(() => {
      const prior = stateManager.getAgentDraft('d1');
      workspace._persistAllModuleStates();
      if (repeated || !receiptRevision || prior?.base.revision !== receiptRevision) return;
      workspace._persistAllModuleStates();
      repeated = { sameGeneration: stateManager.getAgentDraft('d1') === prior, range: [prior.local.lower, prior.local.upper] };
      data().model.note = 'later mounted input';
    });

    try {
      const synchronizing = merge.onStoreChange({ projectId, instanceIds: ['d1'], structureChanged: false });
      try {
        assertEqual((await entered.promise).status, 'committed');
        data().model.lower = 9;
        assertEqual(stateManager.getModuleState('d1').lower, 3);
        assertEqual((await foreignWrite({ storedNote: 'later Store revision' })).status, 'committed');
      } finally { hold.resolve(); }
      await synchronizing;
      assertDeepEqual(repeated, { sameGeneration: true, range: [9, 8] });
      assertEqual(requests.length, 1);
      const view = merge.getConflict(projectId);
      assertEqual(view.canConfirm, false);
      const entry = view.entries.get('d1');
      assertDeepEqual([entry.intent.local.lower, entry.intent.local.upper], [9, 8]);
      assertDeepEqual([data().model.lower, data().model.upper], [9, 10]);
      assertEqual(entry.intent.local.note, 'later mounted input');
      assertEqual(entry.result.value.storedNote, 'later Store revision');
      const group = entry.result.conflicts.find(unit => unit.invariant === 'range');
      merge.choose(projectId, 'd1', group.id, 'remote');
      await merge.confirm(projectId);
      assertEqual(merge.hasConflict(projectId), false);
      const saved = (await adapter.readRevisionedProject(projectId)).instances.get('d1').value;
      assertDeepEqual([saved.lower, saved.upper, saved.note, saved.storedNote],
        [3, 8, 'later mounted input', 'later Store revision']);
    } finally { unregister(); }
  });

  test('the mounted controls follow the offline cursor until the Store confirms it', async () => {
    let fixture;
    const { mod, data, context } = await mount(true, { beforeOpen: async ({ mod, context }) => {
      fixture = await makeRevisionedInstances({ module: mod, moduleId: mod.Model.moduleName,
        states: { d1: { name: 'start', n: 0 } } });
      context.instanceId = 'd1';
      context.stateManager = fixture.stateManager;
      context.eventBus = fixture.bus;
      context.modelRecord = await fixture.instances.ensureModel('d1');
    } });
    data().model.n = 1;
    await flush();
    await fixture.stateManager.flushNow();
    const commit = fixture.adapter.commitProject.bind(fixture.adapter);
    fixture.adapter.commitProject = async () => ({ status: 'unconfirmed' });
    assertTrue(await mod.historyStep('undo'));
    assertEqual(data().model.n, 0);
    assertEqual(mod.historyCan('undo'), false);
    assertEqual(mod.historyCan('redo'), true);
    assertEqual(context.modelRecord.history.canRedo, false);
    assertTrue(await mod.historyStep('redo'));
    assertEqual(data().model.n, 1);
    assertEqual(mod.historyCan('redo'), false);
    fixture.adapter.commitProject = commit;
    await fixture.stateManager.retrySaving();
    assertEqual(context.modelRecord.draftHistory, undefined);
    assertEqual(context.modelRecord.history.canUndo, true);
    assertTrue(await mod.historyStep('undo'));
    assertEqual(data().model.n, 0);
  });

  test('Phasenwechsel speichert offene Tabellenänderung und erhält Historie beim verknüpften Lesen', async () => {
    const Grid = defineModel({
      fields: { cells: table() },
      commands: {
        put: command({ params: { n: number() }, run({ n }) {
          recordInverse(this, { type: 'put', n: this.cells.columns[0][0] });
          this.cells.columns[0][0] = n;
          markTableChanged(this, this.cells);
        } }),
      },
    });
    let instances;
    const { context, mod, container, data } = await mount({ mode: 'inverse' }, {
      Model: Grid, html: '<span></span>',
      beforeOpen: async ({ mod, context }) => {
        const { stateManager, instanceId, eventBus } = context;
        stored[instanceId] = Grid.fromJSON({ cells: { rowCount: 1, columns: [[0]] } }).toJSON();
        stateManager.get = () => ({ define: [{ instanceId, moduleId: mod.id }] });
        instances = createInstances({
          stateManager, eventBus, i18n: context.i18n, moduleRegistry: { loadModule: async () => mod, getLoaded: () => mod },
          workspace: { getLiveViewmodel: () => null, isPending: () => false, whenInstanceReady: async () => null },
          createSource: () => ({ list: () => [], read: () => ({}) }),
        });
        context.modelRecord = await instances.ensureModel(instanceId);
      },
    });
    data().model.put({ n: 4 });
    await flush();
    data().model.put({ n: 6 });
    await flush();
    assertEqual(context.stateManager.getModuleState(context.instanceId).cells.columns[0][0], 4);
    assertTrue(mod.historyCan('undo'));
    const workspace = Object.create(Workspace.prototype);
    workspace._stateManager = context.stateManager;
    workspace._instances = new Map([[context.instanceId, mod]]);
    workspace._instanceService = instances;
    workspace._persistAllModuleStates();
    container.remove();
    await flush();
    assertEqual(await instances.withModel(context.instanceId, model => model.cells.columns[0][0]), 6);
    assertTrue(context.modelRecord.history.canUndo);
  });

  test('erneuter Mount bindet denselben Model-Record und behält seinen Verlauf', async () => {
    let instances;
    const { context, mod, container, data } = await mount(true, {
      beforeOpen: async ({ mod, context }) => {
        const { stateManager, instanceId, eventBus } = context;
        const modules = [{ instanceId, moduleId: mod.id }];
        stateManager.get = () => ({ define: modules });
        instances = createInstances({
          stateManager, eventBus, i18n: context.i18n, moduleRegistry: { loadModule: async () => mod, getLoaded: () => mod },
          workspace: { getLiveViewmodel: () => null, isPending: () => false, whenInstanceReady: async () => null },
          createSource: () => ({ list: () => [], read: () => ({}) }),
        });
        context.modelRecord = await instances.ensureModel(instanceId);
      },
    });
    const record = context.modelRecord;
    data().model.inc();
    await flush();
    assertEqual(mod.historyCan('undo'), true);
    await mod.destroy();
    await mod.init(container, context);
    assertEqual(Alpine.raw(data().model), record.model);
    assertEqual(await instances.ensureModel(context.instanceId), record);
    assertEqual(mod.historyCan('undo'), true);
    mod.historyStep('undo');
    assertEqual(data().model.n, 0);
  });
});

let focused = null;
const leave = (el) => { focused = null; el.dispatchEvent(new FocusEvent('focusout', { bubbles: true })); };
/** Moves the focus like a user does: the old field is left first. */
function focus(el) {
  if (focused === el) return;
  if (focused) leave(focused);
  focused = el;
  el.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
}

/** Types like a user does: the key, then the new text. */
async function type(input, value) {
  focus(input);
  input.dispatchEvent(new KeyboardEvent('keydown', { key: value.at(-1) ?? 'Backspace', bubbles: true }));
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  await flush();
}

const enter = (el) => el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));

/** Chooses in a list or ticks a box; the focus stays there. */
async function choose(el, value) {
  focus(el);
  if (el.type === 'checkbox') el.checked = value; else el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
  await flush();
}

/** What a phase change does: the instance stays, Alpine tears the component down and builds it anew. */
async function detach(container) { Alpine.destroyTree(container); container.remove(); await flush(); }
async function attach(container) { document.body.append(container); Alpine.initTree(container); await flush(); }

/** Undoes everything; what `read` returns after each step. */
async function undoAll(mod, read) {
  const seen = [];
  while (mod.historyCan('undo') && seen.length < 20) { mod.historyStep('undo'); await flush(); seen.push(read()); }
  return seen;
}

suite('createModule — closed project', () => {
  async function mountClosed() {
    const m = await mount(true);
    m.data().model.inc({});
    await flush();
    m.notes = [];
    m.context.notify = (...args) => m.notes.push(args);
    m.context.stateManager.isCompleted = () => true;
    return m;
  }

  test('commands, fields, undo and setState leave the model as it is', async () => {
    const { mod, data } = await mountClosed();
    for (const run of [() => data().model.inc({}), () => { data().model.name = 'x'; }]) {
      let error = null;
      try { run(); } catch (err) { error = err; }
      assertEqual(error?.code, 'project_completed');
    }
    assertEqual(mod.historyStep('undo'), false);
    mod.setState({ name: 'x', n: 9 });
    await flush();
    assertDeepEqual([data().model.name, data().model.n], ['start', 1]);
  });

  test('an automatic change (amend) may still adjust the view in memory', async () => {
    const { mod, data } = await mountClosed();
    mod.historyAmend(() => data().model.inc({}));
    assertEqual(data().model.n, 2);
    let refused = false;
    try { data().model.inc({}); } catch { refused = true; }
    assertTrue(refused);
  });

  test('reopening allows undo of the last step before closing', async () => {
    const { mod, data, context } = await mountClosed();
    context.stateManager.isCompleted = () => false;
    assertTrue(mod.historyStep('undo'));
    assertEqual(data().model.n, 0);
  });
});

suite('createModule history', () => {
  test('Kommando erzeugt einen Schritt, gleicher Stand keinen zweiten', async () => {
    const { mod, data } = await mount({ depth: 3 });
    assertEqual(mod.historyCan('undo'), false);
    data().model.inc({});
    await flush();
    assertEqual(mod.historyCan('undo'), true);
    data().model.name = 'start';
    data().model.n = 1;
    await flush();
    assertTrue(mod.historyStep('undo'));
    assertEqual(data().model.n, 0);
    assertEqual(mod.historyCan('undo'), false, 'gleicher Stand erzeugte keinen zweiten Schritt');
  });

  test('Tippen im Feld: bis zum Verlassen ein Schritt', async () => {
    const { mod, container, data } = await mount(true);
    const input = container.querySelector('.f');
    for (const v of ['a', 'ab', 'abc']) await type(input, v);
    leave(input);
    assertTrue(mod.historyStep('undo'));
    assertEqual(data().model.name, 'start');
    assertEqual(mod.historyCan('undo'), false);
    assertTrue(mod.historyStep('redo'));
    assertEqual(data().model.name, 'abc');
  });

  test('Rückgängig bei noch gesetztem Fokus: ein Schritt, Text ganz weg, Wiederholen bringt ihn zurück', async () => {
    const { mod, container, data } = await mount(true);
    await type(container.querySelector('.f'), 'getippt');
    mod.historyStep('undo');
    await flush();
    assertEqual(data().model.name, 'start');
    mod.historyStep('redo');
    await flush();
    assertEqual(data().model.name, 'getippt');
  });

  test('historyStep schreibt ins lebende Model zurück: kein Remount, persistiert, kein neuer Schritt', async () => {
    const { mod, container, context, data } = await mount(true);
    const root = container.querySelector('[x-data]');
    data().marker = 'same';
    data().model.inc({});
    await flush();
    assertEqual(stored[context.instanceId].n, 1);
    assertTrue(mod.historyStep('undo'));
    await flush();
    assertEqual(container.querySelector('[x-data]'), root, 'dasselbe Element');
    assertEqual(data().marker, 'same', 'dieselbe Komponente');
    assertEqual(data().model.n, 0);
    assertEqual(stored[context.instanceId].n, 0);
    assertEqual(stored[context.instanceId].name, 'start');
    assertEqual(mod.historyCan('undo'), false);
    assertEqual(mod.historyCan('redo'), true);
    assertEqual(mod._history.canUndo, false, 'Zurückschreiben erzeugte keinen Schritt');
  });

  test('_historyFlags folgt dem Verlauf', async () => {
    const { mod, data } = await mount(true);
    assertEqual(mod._historyFlags.canUndo, false);
    data().model.inc({});
    await flush();
    assertEqual(mod._historyFlags.canUndo, true);
    mod.historyStep('undo');
    assertEqual(mod._historyFlags.canUndo, false);
    assertEqual(mod._historyFlags.canRedo, true);
  });

  test('setState, loadExample und applyRemoteState leeren den Verlauf', async () => {
    const { mod, data } = await mount(true);
    data().model.inc({}); await flush();
    assertTrue(mod.historyCan('undo'), 'stelle 1');
    mod.setState({ name: 'x', n: 5 });
    await flush();
    assertEqual(mod.historyCan('undo'), false);

    data().model.inc({}); await flush();
    assertTrue(mod.historyCan('undo'), 'stelle 2');
    mod.applyRemoteState({ name: 'r', n: 9 });
    await flush();
    assertEqual(mod.historyCan('undo'), false);
    assertEqual(data().model.n, 9);

    data().model.inc({}); await flush();
    assertTrue(mod.historyCan('undo'), 'stelle 3');
    await mod.loadExample?.({ data: { name: 'e', n: 2 }, meta: { id: 'e' } });
    await flush();
    assertEqual(mod.historyCan('undo'), false);
  });

  test('ohne history: kein Verlauf, kein Aufzeichnen', async () => {
    const { mod, data } = await mount(undefined);
    data().model.inc({}); await flush();
    assertEqual(mod.historyCan('undo'), false);
    assertEqual(mod.historyStep('undo'), false);
    assertEqual(mod._history ?? null, null);
  });

  test('destroy verwirft den Verlauf', async () => {
    const { mod, data } = await mount(true);
    data().model.inc({}); await flush();
    await mod.destroy();
    assertEqual(mod.historyCan('undo'), false);
  });

  test('abgeschlossenes Projekt: historyStep schreibt nichts zurück', async () => {
    const { mod, context, data } = await mount(true);
    data().model.name = 'neu'; await flush();
    context.stateManager.isCompleted = () => true;
    assertEqual(mod.historyStep('undo'), false);
    assertEqual(data().model.name, 'neu');
  });

  test('historyBegin/historyEnd: zwei Kommandos sind ein Schritt', async () => {
    const { mod, data } = await mount(true);
    mod.historyBegin();
    data().model.inc({}); await flush();
    data().model.inc({}); await flush();
    mod.historyEnd();
    assertTrue(mod.historyCan('undo'), 'die Flags folgen dem Schließen');
    assertTrue(mod.historyStep('undo'));
    await flush();
    assertEqual(data().model.n, 0);
    assertEqual(mod.historyCan('undo'), false);
  });

  test('a cancelled scoped removal leaves the live module and its Undo button intact', async () => {
    const { mod, container, context, data } = await mount(true);
    const id = context.instanceId;
    const phases = { define: [{ instanceId: id, moduleId: mod.id }] };
    const ws = Object.assign(Object.create(Workspace.prototype), {
      _activeInstanceId: id, _activePhase: 'define', _eventBus: context.eventBus,
      _containers: new Map([[id, container]]), _instances: new Map([[id, mod]]), _pending: new Map(),
      _tabsEl: document.createElement('div'), _actionsEl: document.createElement('div'),
      _actionEffectDisposers: [], _i18n: context.i18n, _moduleArea: container.parentElement,
      _buildContext: () => context, _moduleRegistry: { instantiate: async () => ({}) },
      _stateManager: {
        isCompleted: () => false,
        get: (path) => path === 'phases' ? phases : phases[path.slice(7)],
      },
    });
    mod.historyBegin();
    data().model.inc({});
    await flush();
    mod.historyEnd();
    ws._renderActions();
    const undo = ws._actionsEl.querySelector('button[data-history="undo"]');
    const view = container.firstElementChild;
    assertEqual(undo.disabled, false);

    const ctrl = new AbortController();
    const removal = ws.removeInstance(id, () => true, () => !ctrl.signal.aborted);
    ctrl.abort();
    assertEqual(await removal, false);
    assertTrue(ws.getInstance(id) === mod, 'the original module must survive');
    assertEqual(container.firstElementChild, view);
    assertEqual(ws._actionsEl.querySelector('button[data-history="undo"]'), undo);
    assertEqual(undo.disabled, false);
    undo.click();
    await flush();
    assertEqual(data().model.n, 0);
    ws._actionEffectDisposers.forEach((dispose) => dispose());
  });

  test('historyBegin: the typing before it stays its own step, leaving the field does not end the group', async () => {
    const { mod, container, data } = await mount(true);
    const input = container.querySelector('.f');
    await type(input, 'typed');
    mod.historyBegin();
    data().model.inc({}); await flush();
    leave(input);
    data().model.inc({}); await flush();
    mod.historyEnd();
    assertTrue(mod.historyStep('undo'));
    assertDeepEqual([data().model.name, data().model.n], ['typed', 0]);
    assertTrue(mod.historyStep('undo'));
    assertEqual(data().model.name, 'start');
    assertEqual(mod.historyCan('undo'), false);
  });

  test('ohne history: keine Haken historyBegin/historyEnd', async () => {
    const { mod } = await mount(undefined);
    assertEqual(typeof mod.historyBegin, 'undefined');
    assertEqual(typeof mod.historyEnd, 'undefined');
  });

  test('history mit manualPersist wird abgelehnt', () => {
    let err = null;
    try {
      createModule({
        descriptor: { id: 'hist-mp', phase: 'define' }, config: { manualPersist: true },
        Model: own(Doc), view() { return {}; }, history: true,
      });
    } catch (e) { err = e; }
    assertTrue(err !== null && /manualPersist/.test(err.message));
  });
});

suite('createModule history — Modus inverse', () => {
  const opts = { Model: Vals, html: '<span x-text="model.vals.join()"></span>', initial: { vals: [0, 0, 0] } };

  test('restartHistory drops the steps and keeps the state; later steps count again', async () => {
    const { mod, data } = await mount({ mode: 'inverse' }, opts);
    data().model.set({ i: 0, v: 1 });
    await flush();
    mod.restartHistory();
    assertEqual(mod.historyCan('undo'), false);
    assertDeepEqual([...data().model.vals], [1, 0, 0]);
    data().model.set({ i: 1, v: 2 });
    await flush();
    assertTrue(mod.historyStep('undo'));
    assertDeepEqual([...data().model.vals], [1, 0, 0]);
  });

  test('drei Kommandos: dreimal zurück zum Ausgang, dreimal vor zum Endstand, ohne toJSON', async () => {
    const { mod, data } = await mount({ mode: 'inverse' }, opts);
    const m = data().model;
    m.set({ i: 0, v: 1 });
    m.set({ i: 1, v: 2 });
    m.set({ i: 0, v: 3 });
    await flush();
    assertDeepEqual([...m.vals], [3, 2, 0]);
    const raw = Alpine.raw(m);
    let calls = 0;
    const orig = raw.toJSON;
    raw.toJSON = function () { calls += 1; return orig.call(this); };
    try {
      for (let k = 0; k < 3; k++) assertTrue(mod.historyStep('undo'), `undo ${k}`);
      assertEqual(calls, 0, 'Rückgängig ruft toJSON nicht');
      assertDeepEqual([...m.vals], [0, 0, 0]);
      assertEqual(mod.historyCan('undo'), false);
      for (let k = 0; k < 3; k++) assertTrue(mod.historyStep('redo'), `redo ${k}`);
      assertEqual(calls, 0, 'Wiederholen ruft toJSON nicht');
      assertDeepEqual([...m.vals], [3, 2, 0]);
      assertEqual(mod.historyCan('redo'), false);
    } finally {
      delete raw.toJSON;
    }
    await flush();
    assertTrue(mod.historyStep('undo'));
    await flush();
    assertDeepEqual([...m.vals], [1, 2, 0], 'erneut zurück nach Wiederholen');
    assertTrue(mod.historyCan('redo'));
  });

  test('historyBegin, zehn Kommandos, historyEnd: ein Schritt', async () => {
    const { mod, data } = await mount({ mode: 'inverse', depth: 5 }, opts);
    const m = data().model;
    mod.historyBegin();
    for (let k = 1; k <= 10; k++) m.set({ i: k % 3, v: k });
    mod.historyEnd();
    await flush();
    assertTrue(mod.historyStep('undo'));
    assertDeepEqual([...m.vals], [0, 0, 0]);
    assertEqual(mod.historyCan('undo'), false);
    assertTrue(mod.historyStep('redo'));
    assertDeepEqual([...m.vals], [9, 10, 8]);
  });

  test('Rückgängig persistiert über den Speicher-Watch', async () => {
    const { mod, context, data } = await mount({ mode: 'inverse' }, opts);
    data().model.set({ i: 2, v: 7 });
    await flush();
    assertDeepEqual(stored[context.instanceId].vals, [0, 0, 7]);
    mod.historyStep('undo');
    await flush();
    assertDeepEqual(stored[context.instanceId].vals, [0, 0, 0]);
  });

  test('Fehler mitten im Schritt: Model und beide Stapel wie vor dem Versuch', async () => {
    const { mod, data } = await mount({ mode: 'inverse' }, { ...opts, Model: Faulty });
    const m = data().model;
    mod.historyBegin();
    m.bad({});              // Umkehrung 'explode' wirft (läuft als zweite)
    m.set({ i: 0, v: 5 });  // Umkehrung läuft zuerst und gelingt
    mod.historyEnd();
    await flush();
    const before = [...m.vals];
    assertDeepEqual(before, [5, 0, 9]);
    let err = null;
    try { mod.historyStep('undo'); } catch (e) { err = e; }
    await flush();
    assertTrue(err !== null && /boom/.test(err.message), 'der Fehler wird weitergereicht');
    assertDeepEqual([...m.vals], before, 'Model wie vor dem Versuch');
    assertEqual(mod._history._undo.length, 1, 'Schritt liegt wieder auf dem Rückgängig-Stapel');
    assertEqual(mod._history._redo.length, 0);
    assertTrue(mod.historyCan('undo'));
    assertEqual(mod.historyCan('redo'), false);
  });

  test('Fehler beim Rückrollen: Verlauf wird zurückgesetzt', async () => {
    const { mod, data } = await mount({ mode: 'inverse' }, { ...opts, Model: Faulty });
    const m = data().model;
    mod.historyBegin();
    m.bad({});
    m.trap({});
    mod.historyEnd();
    await flush();
    let err = null;
    try { mod.historyStep('undo'); } catch (e) { err = e; }
    assertTrue(err !== null && /boom/.test(err.message));
    assertEqual(mod.historyCan('undo'), false);
    assertEqual(mod.historyCan('redo'), false);
  });

  test('history mit unbekanntem mode wird abgelehnt', () => {
    let err = null;
    try {
      createModule({ descriptor: { id: 'hist-mode', phase: 'define' },
        Model: own(Vals), view() { return {}; }, history: { mode: 'snapshot' } });
    } catch (e) { err = e; }
    assertTrue(err !== null && /history must be/.test(err.message));
  });

  test('a command parameter named type is rejected in mode inverse, allowed with snapshot history', () => {
    const Kinds = defineModel({
      fields: { kind: text({ default: 'a' }) },
      commands: { setKind: command({ params: { type: text() }, run({ type }) { this.kind = type; } }) },
    });
    const mk = (id, history) => createModule({ descriptor: { id, phase: 'define' }, Model: own(Kinds), view() { return {}; }, history });
    let err = null;
    try { mk('hist-reserved', { mode: 'inverse' }); } catch (e) { err = e; }
    assertTrue(err !== null, 'mode inverse rejects the parameter');
    assertTrue(/^createModule\(hist-reserved\): command setKind: parameter type is reserved in history mode inverse/.test(err.message), err.message);
    mk('hist-reserved-snapshot', true);
  });
});

suite('createModule onCommand und ctx.history', () => {
  const opts = { Model: Vals, html: '<span x-text="model.vals.join()"></span>', initial: { vals: [0, 0, 0] } };

  test('onCommand: je Kommando mit { instanceId, eventBus }, auch je Umkehr-Kommando beim Rückgängig', async () => {
    const calls = [];
    const { mod, context, data } = await mount({ mode: 'inverse' }, {
      ...opts, base: { onCommand: (name, ctx) => calls.push([name, ctx]) },
    });
    data().model.set({ i: 0, v: 4 });
    assertEqual(calls.length, 1);
    assertEqual(calls[0][0], 'set');
    assertEqual(calls[0][1].instanceId, context.instanceId);
    assertTrue(calls[0][1].eventBus === context.eventBus, 'der Bus des Kontexts');
    mod.historyStep('undo');
    assertEqual(calls.length, 2, 'Rückgängig meldet sein Umkehr-Kommando');
    assertEqual(calls[1][0], 'set');
  });

  test('onCommand: Laden eines Fremdstands meldet mit name null', async () => {
    const calls = [];
    const { mod } = await mount({ mode: 'inverse' }, { ...opts, base: { onCommand: (name) => calls.push(name) } });
    mod.applyRemoteState({ vals: [1, 1, 1] });
    assertDeepEqual(calls, [null]);
    mod.setState({ vals: [2, 2, 2] });
    assertDeepEqual(calls, [null, null]);
  });

  test('onCommand: auch am Model ohne Mount (loadDetached)', () => {
    const calls = [];
    const mod = createModule({
      descriptor: { id: 'oncmd-detached', phase: 'define' },
      Model: own(Vals), view() { return {}; }, onCommand: (name, ctx) => calls.push([name, ctx.instanceId]),
    });
    const bus = { emit: () => {} };
    const m = mod.loadDetached({ vals: [0, 0, 0] }, { instanceId: 'd1', eventBus: bus });
    m.set({ i: 1, v: 3 });
    assertDeepEqual(calls, [['set', 'd1']]);
  });

  test('onCommand muss eine Funktion sein', () => {
    let err = null;
    try {
      createModule({ descriptor: { id: 'oncmd-bad', phase: 'define' },
        Model: own(Vals), view() { return {}; }, onCommand: 'x' });
    } catch (e) { err = e; }
    assertTrue(err !== null && /onCommand must be a function/.test(err.message));
  });

  test('ctx.history: can und step erreichen den Verlauf der Instanz', async () => {
    let hist = null;
    const { data } = await mount({ mode: 'inverse' }, { ...opts, base: { view(ctx) { return { init() { hist = ctx.history; } }; } } });
    assertTrue(hist !== null, 'ctx.history mit history');
    assertEqual(hist.can('undo'), false);
    data().model.set({ i: 2, v: 9 });
    await flush();
    assertTrue(hist.can('undo'));
    assertTrue(hist.step('undo'));
    assertDeepEqual([...data().model.vals], [0, 0, 0]);
    assertTrue(hist.can('redo'));
  });

  test('ctx.history.amend: die Änderung im Rückruf läuft in den vorigen Schritt', async () => {
    let hist = null;
    const { mod, data } = await mount(true, { base: { view(ctx) { return { init() { hist = ctx.history; } }; } } });
    data().model.name = 'neu';
    await flush();
    hist.amend(() => { data().model.n = 5; });
    await flush();
    assertTrue(mod.historyStep('undo'));
    await flush();
    assertEqual(data().model.name, 'start');
    assertEqual(data().model.n, 0, 'ein Rückgängig nimmt beides zurück');
    assertEqual(mod.historyCan('undo'), false);
    assertTrue(mod.historyStep('redo'));
    await flush();
    assertEqual(data().model.n, 5);
    // Danach zeichnet eine Änderung wieder einen eigenen Schritt auf.
    data().model.n = 6;
    await flush();
    assertTrue(mod.historyStep('undo'));
    assertEqual(data().model.n, 5);
  });

  test('Widget-Dienste: history.amend faltet in den vorigen Schritt, ohne history null', async () => {
    const { mod, data } = await mount(true);
    const svc = data()._ui.services;
    data().model.name = 'neu';
    await flush();
    svc.history.amend(() => { data().model.n = 5; });
    await flush();
    assertTrue(mod.historyStep('undo'));
    await flush();
    assertEqual(data().model.n, 0);
    assertEqual(mod.historyCan('undo'), false);
    // Eine noch nicht aufgezeichnete Änderung wird zuerst ihr eigener Schritt.
    data().model.name = 'zwei';
    svc.history.amend(() => { data().model.n = 7; });
    await flush();
    assertTrue(mod.historyStep('undo'));
    await flush();
    assertEqual(data().model.name, 'start');
    assertEqual(data().model.n, 0, 'Rückgängig nimmt die Änderung samt Folgeänderung zurück');
    const plain = await mount(undefined);
    assertEqual(plain.data()._ui.services.history, null);
  });

  test('amend with everyStep: undo and redo keep what was adopted, and only that', async () => {
    const Adopt = defineModel({
      fields: { name: text({ default: '' }) },
      view: { edits: object({ title: text({ optional: true }), note: text({ optional: true }) }, { optional: true }) },
    });
    const { mod, data } = await mount(true, { Model: Adopt, html: '<span x-text="model.name"></span>', initial: { name: 'start', edits: { note: 'old' } } });
    const state = () => [data().model.name, data().model.edits.title, data().model.edits.note];
    data().model.edits = { note: 'new' }; await flush();
    data().model.name = 'one'; await flush();
    data().model.name = 'two'; await flush();
    mod.historyStep('undo'); await flush();
    data()._ui.services.history.amend(() => { data().model.edits = { ...data().model.edits, title: 'Alt' }; }, { everyStep: true });
    await flush();
    mod.historyStep('redo'); await flush();
    assertDeepEqual(state(), ['two', 'Alt', 'new']);
    assertDeepEqual(await undoAll(mod, state), [['one', 'Alt', 'new'], ['start', 'Alt', 'new'], ['start', 'Alt', 'old']]);
  });

  test('ctx.history ist null ohne history', async () => {
    let hist;
    await mount(undefined, { ...opts, base: { view(ctx) { return { init() { hist = ctx.history; } }; } } });
    assertEqual(hist, null);
  });
  test('Ansichtsfeld: im Abzugsverlauf gespeichert und ein eigener Schritt (kein Weg ohne Schritt)', async () => {
    const WithView = defineModel({
      fields: { name: text({ default: '' }) },
      view: { open: boolean({ default: false }) },
    });
    const { mod, context, data } = await mount(true, { Model: WithView, html: '<span x-text="model.name"></span>', initial: { name: 'start' } });
    assertEqual(mod.historyCan('undo'), false);
    data().model.open = true;
    await flush();
    assertEqual(stored[context.instanceId].open, true, 'Ansichtsfeld wird gespeichert');
    assertEqual(mod.historyCan('undo'), true, 'Ansichtsfeld ist ein Verlaufsschritt (makigami-Spec, Nachtrag 2b)');
    assertTrue(mod.historyStep('undo'));
    await flush();
    assertEqual(data().model.open, false, 'Rückgängig nimmt das Ansichtsfeld zurück');
  });

  test('a follow-up after a view step belongs to the change before it', async () => {
    const WithView = defineModel({
      fields: { name: text({ default: '' }), made: text({ default: '' }) },
      view: { open: boolean({ default: false }) },
    });
    const { mod, data } = await mount(true, { Model: WithView, html: '<span x-text="model.name"></span>', initial: { name: 'start' } });
    const state = () => [data().model.name, data().model.made, data().model.open];
    data().model.name = 'new'; await flush();
    data().model.open = true; await flush();
    data()._ui.services.history.amend(() => { data().model.made = 'for new'; });
    await flush();
    mod.historyStep('undo'); await flush();
    assertDeepEqual(state(), ['new', 'for new', false], 'undoing the view step keeps the follow-up');
    mod.historyStep('undo'); await flush();
    assertDeepEqual(state(), ['start', '', false]);
  });
});

suite('createModule history: every user action is one step', () => {
  const Rows = defineModel({
    fields: {
      name: text({ default: '' }), pick: text({ default: '' }), on: boolean({ default: false }),
      rows: list(text(), { default: () => [] }),
    },
    commands: {
      add: command({ params: { label: text() }, run({ label }) { this.rows = [...this.rows, label]; } }),
    },
  });
  const initial = { name: 'start', pick: '', on: false, rows: [] };
  const html = `<input class="f" x-model="model.name">
    <select class="s" x-model="model.pick"><option value=""></option><option>a</option><option>b</option></select>
    <input class="c" type="checkbox" x-model="model.on">
    <form x-command-form="add"><input class="p" x-param="label"></form>
    <input class="r" type="range" min="0" max="9" x-model="model.name">`;
  const mountRows = () => {
    registerCommandDirectives(Alpine);
    return mount(true, { Model: Rows, html, initial: { ...initial } });
  };

  test('a change right after undo is a step and drops redo', async () => {
    const { mod, data } = await mount(true);
    data().model.inc({}); await flush();
    mod.historyStep('undo');
    data().model.name = 'next';
    await flush();
    assertEqual(mod.historyCan('redo'), false);
    assertDeepEqual(await undoAll(mod, () => [data().model.name, data().model.n]), [['start', 0]]);
  });

  test('a change between the effects of undo and the next timer is a step', async () => {
    const { mod, data } = await mount(true);
    data().model.inc({}); await flush();
    mod.historyStep('undo');
    for (let i = 0; i < 10; i++) await Promise.resolve();
    data().model.name = 'next';
    for (let i = 0; i < 10; i++) await Promise.resolve();
    assertEqual(mod.historyCan('redo'), false);
    assertDeepEqual(await undoAll(mod, () => data().model.name), ['start']);
  });

  test('undo right after a change takes that change back, redo returns it', async () => {
    const { mod, data } = await mount(true);
    data().model.name = 'one'; await flush();
    data().model.inc({});
    assertTrue(mod.historyStep('undo'));
    await flush();
    assertDeepEqual([data().model.name, data().model.n], ['one', 0]);
    assertTrue(mod.historyStep('redo'));
    await flush();
    assertDeepEqual([data().model.name, data().model.n], ['one', 1]);
  });

  test('list and box: each choice is a step although the focus stays, also after undo and redo', async () => {
    const { mod, container, data } = await mountRows();
    const list = container.querySelector('.s');
    const box = container.querySelector('.c');
    const read = () => [data().model.pick, data().model.on];
    await choose(list, 'a');
    await choose(list, 'b');
    await choose(box, true);
    await choose(box, false);
    assertDeepEqual(await undoAll(mod, read), [['b', true], ['b', false], ['a', false], ['', false]]);
    mod.historyStep('redo'); await flush();
    assertDeepEqual(read(), ['a', false]);
    await choose(list, 'b');
    await choose(list, '');
    assertDeepEqual(await undoAll(mod, read), [['b', false], ['a', false], ['', false]]);
  });

  test('a change from elsewhere after a choice is a step of its own although the focus stays', async () => {
    const { mod, container, data } = await mountRows();
    await choose(container.querySelector('.s'), 'a');
    data().model.add({ label: 'one' }); await flush();
    assertDeepEqual(await undoAll(mod, () => [data().model.pick, data().model.rows.length]), [['a', 0], ['', 0]]);
  });

  test('slider: a drag is one step, the next drag another', async () => {
    const { mod, container, data } = await mountRows();
    const slider = container.querySelector('.r');
    focus(slider);
    for (const drag of [['1', '2', '3'], ['4', '5', '6']]) {
      for (const v of drag) { slider.value = v; slider.dispatchEvent(new Event('input', { bubbles: true })); await flush(); }
      slider.dispatchEvent(new Event('change', { bubbles: true })); await flush();
    }
    assertDeepEqual(await undoAll(mod, () => data().model.name), ['3', 'start']);
  });

  test('x-command-form: each Enter is a step', async () => {
    const { mod, container, data } = await mountRows();
    const input = container.querySelector('.p');
    for (const label of ['one', 'two', 'three']) {
      await type(input, label);
      enter(input);
      input.form.requestSubmit();
      await flush();
    }
    assertDeepEqual(await undoAll(mod, () => data().model.rows.length), [2, 1, 0]);
  });

  test('a key command inside a text field is its own step between two typings', async () => {
    const { mod, container, data } = await mountRows();
    const input = container.querySelector('.f');
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') data().model.add({ label: 'row' }); });
    await type(input, 'a');
    await type(input, 'ab');
    enter(input);
    await flush();
    await type(input, 'abc');
    leave(input);
    assertDeepEqual(await undoAll(mod, () => [data().model.name, data().model.rows.length]), [['ab', 1], ['ab', 0], ['start', 0]]);
  });

  test('x-field: rejected typing goes back to the old value and leaves no step', async () => {
    registerFieldDirective(Alpine, { i18n: { t: (k) => k, getLanguage: () => 'en' } });
    const Capped = defineModel({ fields: { n: number({ min: 1, max: 100, default: 50 }) } });
    const { mod, container, data } = await mount(true, { Model: Capped, html: '<input class="f" x-field="model.n">', initial: { n: 50 } });
    const input = container.querySelector('.f');
    await type(input, '3');
    await type(input, '30');
    await type(input, '300');
    assertEqual(data().model.n, 30);
    input.dispatchEvent(new Event('change', { bubbles: true }));
    leave(input);
    await flush();
    assertEqual(data().model.n, 50);
    assertEqual(mod.historyCan('undo'), false);
  });

  test('a field removed while typing leaves no open step', async () => {
    const { mod, container, data } = await mountRows();
    const input = container.querySelector('.f');
    await type(input, 'typed');
    input.remove();
    data().model.add({ label: 'one' }); await flush();
    data().model.add({ label: 'two' }); await flush();
    assertDeepEqual(await undoAll(mod, () => [data().model.name, data().model.rows.length]), [['typed', 1], ['typed', 0], ['start', 0]]);
  });

  test('amend: a change not yet recorded and a change right after it stay steps of their own', async () => {
    let hist = null;
    const { mod, data } = await mount(true, { base: { view(ctx) { return { init() { hist = ctx.history; } }; } } });
    data().model.name = 'one'; await flush();
    data().model.name = 'two';
    hist.amend(() => { data().model.n = 5; });
    data().model.name = 'three';
    await flush();
    assertDeepEqual(await undoAll(mod, () => [data().model.name, data().model.n]), [['two', 5], ['one', 0], ['start', 0]]);
  });

  test('a change right after a remote state is saved and is a step', async () => {
    const { mod, context, data } = await mount(true);
    mod.applyRemoteState({ name: 'remote', n: 1 });
    data().model.inc({});
    await flush();
    assertEqual(stored[context.instanceId].n, 2);
    assertTrue(mod.historyStep('undo'));
    assertEqual(data().model.n, 1);
  });

  test('a remote state itself is not saved back', async () => {
    const { mod, context, data } = await mount(true);
    let saves = 0;
    context.stateManager.setModuleState = () => { saves += 1; };
    mod.applyRemoteState({ name: 'remote', n: 1 });
    await flush();
    assertEqual(data().model.n, 1);
    assertEqual(saves, 0);
  });

  test('table model: a command right after a remote state is saved', async () => {
    const Sheet = defineModel({ fields: { grid: table(), n: number({ default: 0 }) }, commands: {
      setN: command({ params: { v: number() }, run({ v }) { recordInverse(this, { type: 'setN', v: this.n }); this.n = v; } }),
    } });
    const { mod, context, data } = await mount({ mode: 'inverse' }, { Model: Sheet, html: '<span x-text="model.n"></span>', initial: {} });
    mod.applyRemoteState({ n: 3 });
    data().model.setN({ v: 4 });
    await flush();
    mod.flushPersist();
    assertEqual(stored[context.instanceId].n, 4);
    assertTrue(mod.historyCan('undo'));
  });

  test('detached instance: a remote state does not stop later saving, its history restarts', async () => {
    const { mod, container, context, data } = await mount(true);
    data().model.inc({}); await flush();
    await detach(container);
    stored[context.instanceId] = { name: 'remote', n: 7 };
    try { mod.applyRemoteState(stored[context.instanceId]); } catch { /* the workspace ignores it, too */ }
    await attach(container);
    assertEqual(data().model.n, 7);
    assertEqual(mod.historyCan('undo'), false);
    data().model.inc({}); await flush();
    assertEqual(stored[context.instanceId].n, 8);
    assertTrue(mod.historyStep('undo'));
    assertEqual(data().model.n, 7);
  });

  test('detached instance: a write from another module is a step of its own', async () => {
    const { mod, container, context, data } = await mount(true);
    data().model.inc({}); await flush();
    await detach(container);
    stored[context.instanceId] = { ...stored[context.instanceId], name: 'written' };
    await attach(container);
    data().model.inc({}); await flush();
    assertDeepEqual(await undoAll(mod, () => [data().model.name, data().model.n]), [['written', 1], ['start', 1], ['start', 0]]);
  });
  test('detached instance, inverse history: a write from another module into the table cells restarts the history', async () => {
    // Writes the cells in place, as the worksheet's commands do.
    const Grid = defineModel({ fields: { grid: table() }, commands: {
      put: command({
        params: { r: number({ integer: true }), v: number() },
        run({ r, v }) {
          const col = this.grid.columns[0];
          recordInverse(this, { type: 'put', r, v: col[r] });
          col[r] = v;
          markTableChanged(this, this.grid);
        },
      }),
    } });
    const { mod, container, context, data } = await mount({ mode: 'inverse' }, {
      Model: Grid, html: '<span></span>', initial: { grid: { rowCount: 2, columns: [[1, 2]] } },
    });
    data().model.put({ r: 0, v: 5 }); await flush();
    mod.flushPersist();
    await detach(container);
    // Another module writes the way core/instances.js does: load the saved state, run a command, save.
    const { stateManager, instanceId } = context;
    const other = mod.loadDetached(stateManager.getModuleState(instanceId), { instanceId, stateManager });
    other.put({ r: 1, v: 9 });
    stateManager.setModuleState(instanceId, other.toJSON());
    await attach(container);
    assertDeepEqual(data().model.grid.columns[0], [5, 9]);
    assertEqual(mod.historyCan('undo'), false, 'the foreign write went unnoticed: the history was not restarted');
  });
});

suite('createModule history — datasets row ids', () => {
  const ChartDoc = defineModel({
    fields: {
      datasets: datasets({ x: columnRef() }, { multi: true }),
      chart: object({ title: text({ optional: true }) }, { default: () => ({}), seriesEdits: true }),
    },
  });
  const initial = { datasets: [{ x: { instanceId: 'ws', columnId: 'c1' } }, { x: null }], chart: {} };
  const ids = (data) => data().model.datasets.map((r) => r.id ?? null);

  test('one undo removes the chart edit and the assigned ids together', async () => {
    const { mod, data } = await mount(true, { Model: ChartDoc, html: '<span></span>', initial });
    assertDeepEqual(ids(data), [null, null], 'loading writes no id');
    data().model.chart = { title: 'T' };
    await flush();
    assertTrue(ids(data).every((id) => typeof id === 'string'), 'the edit assigns ids');
    assertTrue(mod.historyStep('undo'));
    await flush();
    assertDeepEqual([data().model.chart, ids(data)], [{}, [null, null]]);
    assertEqual(mod.historyCan('undo'), false, 'edit and ids were one step');
  });

  test('an automatic change (amend) assigns no ids', async () => {
    const { mod, data } = await mount(true, { Model: ChartDoc, html: '<span></span>', initial });
    mod.historyAmend(() => { data().model.chart = { title: 'auto' }; });
    await flush();
    assertDeepEqual(ids(data), [null, null]);
  });
});

suite('createModule history — writes into a closed instance', () => {
  const opts = { Model: Vals, html: '<span></span>', initial: { vals: [0, 0, 0] } };
  const inverse = { mode: 'inverse' };

  /** Writes through the real service, which finds the instance not mounted. */
  async function writeClosed({ mod, context }, fn) {
    const { instanceId } = context;
    const stateManager = {
      ...context.stateManager,
      isCompleted: () => false,
      get: (path) => (path === 'phases' ? { define: [{ instanceId, moduleId: mod.id, order: 0 }] } : undefined),
    };
    const svc = createInstances({
      stateManager, eventBus: context.eventBus,
      moduleRegistry: { loadModule: async () => mod, getLoaded: () => mod },
      workspace: { getLiveViewmodel: () => null, isPending: () => false },
      createSource: () => ({ read: () => ({}), list: () => [] }),
    });
    const { mounted: isMounted } = await svc.write(instanceId, fn);
    assertEqual(isMounted, false, 'the instance is closed');
  }
  const vals = (m) => [...m.data().model.vals];
  const undoVals = (m) => undoAll(m.mod, () => vals(m));

  test('never opened: undo takes each write back, redo brings it again', async () => {
    const m = await mount(inverse, { ...opts, beforeOpen: async (closed) => {
      await writeClosed(closed, (model) => model.set({ i: 0, v: 5 }));
      await writeClosed(closed, (model) => model.set({ i: 0, v: 6 }));
    } });
    assertDeepEqual(vals(m), [6, 0, 0]);
    assertDeepEqual(await undoVals(m), [[5, 0, 0], [0, 0, 0]]);
    m.mod.historyStep('redo'); m.mod.historyStep('redo'); await flush();
    assertDeepEqual(vals(m), [6, 0, 0]);
  });

  test('one write with several commands is one step', async () => {
    const m = await mount(inverse, { ...opts, beforeOpen: (closed) => writeClosed(closed, (model) => {
      model.set({ i: 0, v: 5 }); model.set({ i: 0, v: 6 });
    }) });
    assertDeepEqual(await undoVals(m), [[0, 0, 0]]);
  });

  test('opened again: the steps from before stay below the write', async () => {
    const m = await mount(inverse, opts);
    m.data().model.set({ i: 0, v: 1 }); await flush();
    m.mod.flushPersist();
    await detach(m.container);
    await writeClosed(m, (model) => model.set({ i: 1, v: 9 }));
    await attach(m.container);
    m.data().model.set({ i: 2, v: 3 }); await flush();
    assertDeepEqual(await undoVals(m), [[1, 9, 0], [1, 0, 0], [0, 0, 0]]);
  });

  test('opened again: a write that did not go through a command restarts the history', async () => {
    const m = await mount(inverse, opts);
    m.data().model.set({ i: 0, v: 1 }); await flush();
    m.mod.flushPersist();
    await detach(m.container);
    await writeClosed(m, (model) => model.set({ i: 1, v: 9 }));
    await writeClosed(m, (model) => { model.vals = [7, 7, 7]; });
    await writeClosed(m, (model) => model.set({ i: 2, v: 8 }));
    await attach(m.container);
    // Only the last write is known to lead back; what lies before it is not.
    assertDeepEqual(await undoVals(m), [[7, 7, 7]]);
  });

  for (const [name, both] of [
    ['before a command', (model) => { model.vals = [7, 7, 7]; model.set({ i: 0, v: 5 }); }],
    ['after a command', (model) => { model.set({ i: 0, v: 5 }); model.vals = [7, 7, 7]; }],
    ['by a command without an inverse', (model) => { model.set({ i: 0, v: 5 }); model.raw({}); }],
  ]) {
    test(`content changed without an inverse ${name}, in one write: no step leads past it`, async () => {
      const Raw = defineModel({ fields: { vals: list(number(), { default: () => [0, 0, 0] }) }, commands: {
        set: Vals.schema.commands.set,
        raw: command({ params: {}, run() { this.vals = [7, 7, 7]; } }),
      } });
      const m = await mount(inverse, { ...opts, Model: Raw, beforeOpen: async (closed) => {
        await writeClosed(closed, (model) => model.set({ i: 2, v: 1 }));
        await writeClosed(closed, both);
      } });
      assertEqual(m.mod.historyCan('undo'), false);
    });
  }

  test('loading another state after opening drops the steps', async () => {
    const m = await mount(inverse, { ...opts, beforeOpen: (closed) => writeClosed(closed, (model) => model.set({ i: 0, v: 5 })) });
    assertTrue(m.mod.historyCan('undo'));
    m.mod.setState({ vals: [3, 3, 3] }); await flush();
    assertEqual(m.mod.historyCan('undo'), false);
  });

  test('opened again after a remote state: no step leads back past it', async () => {
    const m = await mount(inverse, opts);
    m.data().model.set({ i: 0, v: 1 }); await flush();
    m.mod.flushPersist();
    await detach(m.container);
    await writeClosed(m, (model) => model.set({ i: 1, v: 9 }));
    stored[m.context.instanceId] = { vals: [4, 4, 4] };
    try { m.mod.applyRemoteState(stored[m.context.instanceId]); } catch { /* the workspace ignores it, too */ }
    await attach(m.container);
    assertDeepEqual(vals(m), [4, 4, 4]);
    assertEqual(m.mod.historyCan('undo'), false);
  });

  test('a run that starts while the instance is closed and ends while it is open is one step', async () => {
    const id = `h${seq + 1}`;
    try {
      const m = await mount(inverse, { ...opts, beforeOpen: async (closed) => {
        await writeClosed(closed, (model) => model.set({ i: 0, v: 5 }));
        beginDetachedGroup(id);
        await writeClosed(closed, (model) => model.set({ i: 0, v: 6 }));
      } });
      assertEqual(m.context.instanceId, id);
      m.mod.historyBegin();
      m.data().model.set({ i: 1, v: 7 }); await flush();
      endDetachedGroup(id);
      m.mod.historyEnd();
      assertDeepEqual(await undoVals(m), [[5, 0, 0], [0, 0, 0]]);
    } finally { endDetachedGroup(id); }
  });

  test('snapshot history: every write into the closed instance is a step of its own', async () => {
    const m = await mount(true);
    m.data().model.inc({}); await flush();
    await detach(m.container);
    await writeClosed(m, (model) => { model.name = 'one'; });
    await writeClosed(m, (model) => { model.name = 'two'; });
    await writeClosed(m, () => {});
    await writeClosed(m, (model) => model.inc({}));
    await attach(m.container);
    const seen = () => [m.data().model.name, m.data().model.n];
    assertDeepEqual(await undoAll(m.mod, seen), [['two', 1], ['one', 1], ['start', 1], ['start', 0]]);
    assertTrue(m.mod.historyStep('redo'));
    assertTrue(m.mod.historyStep('redo'));
    assertDeepEqual(seen(), ['one', 1]);
  });

  test('snapshot history: after a remote state only what is known to lead back is a step', async () => {
    const m = await mount(true);
    m.data().model.inc({}); await flush();
    await detach(m.container);
    await writeClosed(m, (model) => { model.name = 'one'; });
    stored[m.context.instanceId] = { name: 'remote', n: 7 };
    try { m.mod.applyRemoteState(stored[m.context.instanceId]); } catch { /* the workspace ignores it, too */ }
    await attach(m.container);
    assertEqual(m.mod.historyCan('undo'), false);
  });

  test('snapshot history: a run that starts while the instance is closed and ends while it is open is one step', async () => {
    const m = await mount(true);
    const id = m.context.instanceId;
    try {
      m.data().model.inc({}); await flush();
      await detach(m.container);
      await writeClosed(m, (model) => { model.name = 'before'; });
      beginDetachedGroup(id);
      await writeClosed(m, () => {});
      await writeClosed(m, (model) => { model.name = 'run 1'; });
      await writeClosed(m, (model) => { model.name = 'run 2'; });
      await attach(m.container);
      m.mod.historyBegin();
      m.data().model.inc({}); await flush();
      endDetachedGroup(id);
      m.mod.historyEnd();
      assertDeepEqual(await undoAll(m.mod, () => [m.data().model.name, m.data().model.n]), [['before', 1], ['start', 1], ['start', 0]]);
    } finally { endDetachedGroup(id); }
  });

  test('snapshot history: a write before the first opening is the starting point, as before', async () => {
    const m = await mount(true, { beforeOpen: (closed) => writeClosed(closed, (model) => model.inc({})) });
    assertEqual(m.data().model.n, 1);
    assertEqual(m.mod.historyCan('undo'), false);
  });
});
