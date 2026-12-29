/**
 * Kerndienst instances: Modulinstanzen lesen und schreiben, ohne sie
 * einzuhängen. Ein Besitzer je Zustand: das lebende Model, solange die Instanz
 * gemountet ist, sonst der gespeicherte Zustand.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue, assertRejects } from '../test-utils.js';
import { createInstances } from '../../js/core/instances.js';
import { initialModel, loadModel } from '../../js/core/initial-model.js';
import { defineModel, command, number, table, markTableChanged } from '../../js/core/model.js';
import { Workspace } from '../../js/ui/workspace.js';
import { StateManager } from '../../js/core/state-manager.js';
import { Doc, makeBus, makeState, targetModule, makeWorkspace, PHASES, setup } from '../helpers/instances-setup.js';

const noRemote = (bus) => assertEqual(bus.emitted.filter(([n]) => n === 'state:remote-changed').length, 0,
  'state:remote-changed darf instances nie senden');

suite('instances.ensureModel', () => {
  test('initialisiert je Instanz genau ein Model ohne Workspace-Mount', async () => {
    let loads = 0;
    const { svc } = setup({ modules: { sipoc: targetModule({ onLoad: () => { loads++; } }) } });
    const [first, second] = await Promise.all([svc.ensureModel('d1'), svc.ensureModel('d1')]);
    assertEqual(loads, 1);
    assertEqual(first.model, second.model);
    assertEqual(first.history, second.history);
    assertEqual(first.history.canUndo, false);
  });

  test('Projektwechsel während des Ladens verwirft die Initialisierung', async () => {
    const { svc, sm } = setup();
    let epoch = 1;
    sm.getProjectEpoch = () => epoch;
    const pending = svc.ensureModel('d1');
    epoch++;
    await assertRejects(() => pending, /unknown_instance/);
    const current = await svc.ensureModel('d1');
    assertEqual(current.epoch, 2);
    assertEqual(current.history.canUndo, false);
  });

  test('gleichwertige Wiederanlage verwirft Publikationen ohne passende Record-Identität', async () => {
    const before = Doc.fromJSON({ _schema: { version: '1.0' }, n: 1 }).toJSON();
    const after = { ...before, n: 9 };
    const { svc, sm } = setup({ states: { d1: before } });
    const first = await svc.ensureModel('d1');
    const change = { projectId: first.projectId, epoch: first.epoch, incarnation: first.incarnation,
      instanceId: first.instanceId, before, after, beforeRevision: 'r1', revision: 'r2', history: { kind: 'snapshot' } };
    svc.releaseModel(first.projectId, first.instanceId);
    const second = await svc.ensureModel('d1');
    assertTrue(second.model !== first.model);
    assertTrue(second.history !== first.history);
    assertEqual(svc.publishCommitted({ ...change, record: first }), false);
    assertEqual(svc.publishCommitted(change), false);
    assertEqual(sm.getConfirmedInstance('d1').revision, 'r1');
  });

  test('eine jüngere bestätigte Revision schützt auch einen wieder gleichen Inhalt', async () => {
    const before = Doc.fromJSON({ _schema: { version: '1.0' }, n: 1 }).toJSON();
    const { svc, sm } = setup({ states: { d1: before } });
    const record = await svc.ensureModel('d1');
    sm.publishRevisionedInstance({ ...record, revision: 'r3', value: { ...before, n: 7 } });
    sm.publishRevisionedInstance({ ...record, revision: 'r4', value: before });
    const change = { ...record, record, before, after: { ...before, n: 5 }, revision: 'r2',
      history: { kind: 'snapshot' } };
    assertEqual(svc.publishCommitted({ ...change, beforeRevision: 'r1' }), false);
    assertEqual(svc.publishCommitted(change), false);
    assertEqual(sm.getConfirmedInstance('d1').revision, 'r4');
    assertEqual(record.model.n, 1);
  });

  test('bestätigter Snapshot erhält genau einen Schritt trotz synchroner Remote-Meldung', async () => {
    const before = Doc.fromJSON({ _schema: { version: '1.0' }, n: 1 }).toJSON();
    const after = Doc.fromJSON({ _schema: { version: '1.0' }, n: 8 }).toJSON();
    const { svc, sm } = setup({ states: { d1: before } });
    const record = await svc.ensureModel('d1');
    const change = { ...record, record, before, after, beforeRevision: 'r1', revision: 'r2', history: { kind: 'snapshot' } };
    assertEqual(svc.publishCommitted(change), true);
    assertEqual(record.model.n, 8);
    assertEqual(svc.publishCommitted(change), false);
    assertEqual(JSON.parse(record.history.undo()).n, 1);
    assertEqual(record.history.canUndo, false);
    assertEqual(sm.writes.length, 0);
  });

  test('verspätete Bestätigung erfasst den beobachteten Commit ohne sein altes Ansichtsdelta', async () => {
    const before = Doc.fromJSON({ _schema: { version: '1.0' }, n: 1, zoom: 1 }).toJSON();
    const after = { ...before, n: 8, zoom: 2 };
    const latestView = { ...after, zoom: 3 };
    const { svc, sm, bus } = setup({ states: { d1: before } });
    const record = await svc.ensureModel('d1');
    sm.publishRevisionedInstance({ ...record, revision: 'r2', value: after });
    sm.publishRevisionedInstance({ ...record, revision: 'r2', value: latestView });
    assertEqual(record.model.zoom, 3);
    assertEqual(record.history.canUndo, false);
    const events = bus.emitted.length;
    const publish = sm.publishRevisionedInstance;
    let republications = 0;
    sm.publishRevisionedInstance = (result) => { republications++; return publish(result); };
    const change = { ...record, record, before, after, beforeRevision: 'r1', revision: 'r2',
      history: { kind: 'snapshot' } };
    assertEqual(svc.publishCommitted({ ...change, after: { ...after, n: 9 } }), false);
    assertEqual(svc.publishCommitted({ ...change, beforeRevision: undefined }), false);
    assertTrue(svc.publishCommitted(change));
    assertEqual(svc.publishCommitted(change), false);
    assertEqual(republications, 0);
    assertEqual(bus.emitted.length, events);
    assertEqual(record.model.zoom, 3);
    assertEqual(sm.getModuleState('d1').zoom, 3);
    assertEqual(JSON.parse(record.history.undo()).n, 1);
    assertEqual(record.history.canUndo, false);
    assertEqual(JSON.parse(record.history.redo()).zoom, 3);
  });

  test('verspäteter Snapshot wird unter lokale Schritte mit offenem Redo eingefügt', async () => {
    const before = Doc.fromJSON({ _schema: { version: '1.0' }, n: 1 }).toJSON();
    const after = { ...before, n: 2 };
    const { svc, sm } = setup({ states: { d1: before } });
    const record = await svc.ensureModel('d1');
    sm.publishRevisionedInstance({ ...record, revision: 'r2', value: after });
    for (const n of [3, 4, 5]) {
      record.model.setN({ n });
      record.history.record(JSON.stringify(record.model.toJSON()));
    }
    const local = JSON.parse(record.history.undo());
    record.model.setN({ n: local.n });
    sm.setModuleState('d1', local);
    record.saved = sm.getModuleState('d1');
    assertEqual(local.n, 4);
    assertTrue(record.history.canRedo);
    const change = { ...record, record, before, after, beforeRevision: 'r1', revision: 'r2',
      history: { kind: 'snapshot' } };
    assertTrue(svc.publishCommitted(change));
    assertEqual(svc.publishCommitted(change), false);
    assertEqual(record.model.n, 4);
    assertTrue(record.history.canRedo);
    assertDeepEqual([record.history.undo(), record.history.undo(), record.history.undo()].map(json => JSON.parse(json).n), [3, 2, 1]);
    assertEqual(record.history.canUndo, false);
    assertDeepEqual([record.history.redo(), record.history.redo(), record.history.redo(), record.history.redo()]
      .map(json => JSON.parse(json).n), [2, 3, 4, 5]);
    assertEqual(record.history.canRedo, false);
  });

  test('eine alte Projektinkarnation liefert bei Lebenszykluskonflikt keine Receipt-Basis', () => {
    const stateManager = Object.create(StateManager.prototype);
    const confirmed = { structure: { value: { phases: PHASES() } },
      instances: new Map([['d1', { revision: 'r2', value: { n: 8 } }]]) };
    stateManager._revisioned = { confirmed, lifecycleConflict: null };
    assertEqual(stateManager.getConfirmedInstance('d1').revision, 'r2');
    stateManager._revisioned.lifecycleConflict = 'changed';
    assertEqual(stateManager.getConfirmedInstance('d1'), null);
  });

  test('fremde bestätigte Fassung setzt einen unpassenden Verlauf zurück', async () => {
    const before = Doc.fromJSON({ _schema: { version: '1.0' }, n: 1 }).toJSON();
    const own = Doc.fromJSON({ _schema: { version: '1.0' }, n: 5 }).toJSON();
    const foreign = Doc.fromJSON({ _schema: { version: '1.0' }, n: 8 }).toJSON();
    const { svc, sm } = setup({ states: { d1: before } });
    const record = await svc.ensureModel('d1');
    svc.publishCommitted({ ...record, record, before, beforeRevision: 'r1', after: own, revision: 'r2', history: { kind: 'snapshot' } });
    sm.publishRevisionedInstance({ ...record, revision: 'r3', value: foreign });
    assertEqual(record.model.n, 8);
    assertEqual(record.history.canUndo, false);
    assertEqual(svc.publishCommitted({ ...record, record, before, beforeRevision: 'r1', after: own, revision: 'r2',
      history: { kind: 'snapshot' } }), false);
  });

  test('Bestätigung lässt einen neueren lokalen Entwurf im sichtbaren Cache', async () => {
    const before = Doc.fromJSON({ _schema: { version: '1.0' }, n: 1 }).toJSON();
    const after = Doc.fromJSON({ _schema: { version: '1.0' }, n: 5 }).toJSON();
    const local = Doc.fromJSON({ _schema: { version: '1.0' }, n: 8 }).toJSON();
    const { svc, sm } = setup({ states: { d1: before } });
    const record = await svc.ensureModel('d1');
    record.model.setN({ n: 8 });
    sm.setModuleState('d1', local);
    assertEqual(svc.publishCommitted({ ...record, record, before, after, beforeRevision: 'r1', revision: 'r2', history: { kind: 'snapshot' } }), true);
    assertEqual(record.model.n, 8);
    assertEqual(sm.getModuleState('d1').n, 8);
    assertEqual(JSON.parse(record.history.undo()).n, 5);
  });

  for (const alreadyObserved of [false, true]) {
    const delivery = alreadyObserved ? 'nach Store-Abgleich' : 'mit direkter Publikation';
    test(`eine inverse Änderung nimmt die Kommandos rückwärts zurück (${delivery})`, async () => {
      const before = Doc.fromJSON({ _schema: { version: '1.0' }, n: 1 }).toJSON();
      const after = Doc.fromJSON({ _schema: { version: '1.0' }, n: 8 }).toJSON();
      const inverses = [{ type: 'setN', n: 1 }, { type: 'setN', n: 3 }];
      const { svc, sm } = setup({
        states: { d1: before }, modules: { sipoc: { ...targetModule(), historyOptions: { mode: 'inverse' } } },
      });
      const record = await svc.ensureModel('d1');
      if (alreadyObserved) sm.publishRevisionedInstance({ ...record, revision: 'r2', value: after });
      assertTrue(svc.publishCommitted({ ...record, record, before, after, beforeRevision: 'r1', revision: 'r2',
        history: { kind: 'inverse', commands: inverses } }));
      assertDeepEqual(record.history.undo(), { kind: 'inverse', cmds: [inverses[1], inverses[0]] });
      assertEqual(record.history.canUndo, false);
    });
  }

  test('eine ältere Worksheet-Bestätigung landet nicht über lokalen Zeilenschritten', async () => {
    const before = { rows: ['A', 'B'] };
    const after = { rows: ['A', 'von Agent geändert'] };
    const local = { rows: ['neu', 'A', 'B'] };
    const { svc, sm } = setup({ states: { d1: before }, modules: { sipoc: {
      historyOptions: { mode: 'inverse' },
      loadDetached(saved) { return { rows: [...saved.rows] }; },
    } } });
    const record = await svc.ensureModel('d1');
    record.model.rows.splice(0, 0, 'neu');
    const undoInsert = { type: 'removeRow', row: 0 };
    record.history.recordInverse([undoInsert], []);
    sm.setModuleState('d1', local);
    record.saved = sm.getModuleState('d1');
    const undoAgent = { type: 'writeCell', row: 1, value: 'B' };
    assertTrue(svc.publishCommitted({ ...record, record, before, after, beforeRevision: 'r1',
      revision: 'r2', history: { kind: 'inverse', commands: [undoAgent] } }));
    assertDeepEqual(record.model.rows, local.rows);
    assertDeepEqual(record.history.undo(), { kind: 'inverse', cmds: [undoInsert] });
    assertEqual(record.history.canUndo, false);
  });

  test('inverse Historie initialisiert ohne Tabellenzustand zu serialisieren', async () => {
    const model = { toJSON() { throw new Error('serialisiert'); } };
    const { svc } = setup({ modules: { sipoc: {
      historyOptions: { mode: 'inverse' }, loadDetached: () => model,
    } } });
    const record = await svc.ensureModel('d1');
    assertEqual(record.model, model);
    assertEqual(record.history.canUndo, false);
  });
});

suite('instances.list', () => {
  test('Phasenreihenfolge, darin order; title ist customName oder leer', () => {
    const { svc } = setup();
    assertDeepEqual(svc.list({ modules: ['sipoc'] }), [
      { instanceId: 'd1', moduleId: 'sipoc', phase: 'define', title: 'Erster' },
      { instanceId: 'd2', moduleId: 'sipoc', phase: 'define', title: '' },
      { instanceId: 'm1', moduleId: 'sipoc', phase: 'measure', title: '' },
    ]);
  });
});

suite('instances.read', () => {
  test('gemountete Zielform: read() des lebenden Viewmodels ohne Ansichtsfelder', async () => {
    const vm = { model: Doc.fromJSON({ n: 4 }), read: (opts) => ({ n: 4, zoom: 3, double: 8, opts }) };
    const { svc, bus } = setup({ live: new Map([['d1', vm]]) });
    const out = await svc.read('d1', { fields: ['x'] });
    assertDeepEqual(out, { n: 4, double: 8, opts: { fields: ['x'] } });
    noRemote(bus);
  });

  test('nicht gemountete Zielform: kein Mount, Felder, derived und asyncTasks im Ruhezustand', async () => {
    const saved = { _schema: { version: '1.0' }, n: 5, zoom: 2 };
    const { svc, mods, source, sm } = setup({ states: { d1: saved } });
    const out = await svc.read('d1', { fields: [] });
    assertEqual(out.n, 5);
    assertEqual(out.double, 10);
    assertEqual('zoom' in out, false, 'Ansichtsfeld gestrichen');
    assertDeepEqual(out.asyncTasks, { calc: { running: false, progress: null, error: null } });
    assertEqual(mods.sipoc.reads[0].data, source, 'Leser aus createSource');
    assertDeepEqual(mods.sipoc.reads[0].options, { fields: [] });
    assertEqual(sm.writes.length, 0, 'normalisierter Stand gleich: nichts zurückgeschrieben');
  });

  test('Stand vor der Migration: normalisierte Form wird gespeichert, Revision wie nach einem Mount', async () => {
    const { svc, sm, bus } = setup({ states: { d1: { old: 7 } } });
    await svc.read('d1');
    assertEqual(sm.writes.length, 1, 'normalisierte Form gespeichert');
    assertEqual(sm.getModuleState('d1').n, 7);
    const afterRead = sm.getModuleRevision('d1');
    // Ein Mount lädt den gespeicherten Stand und speichert dessen toJSON().
    const mounted = loadModel(Doc, sm.getModuleState('d1')).toJSON();
    sm.setModuleState('d1', mounted);
    assertEqual(sm.getModuleRevision('d1'), afterRead, 'der Mount ändert die Revision nicht');
    noRemote(bus);
  });

  test('abgeschlossenes Projekt: Lesen normalisiert nicht', async () => {
    const { svc, sm } = setup({ states: { d1: { old: 7 } }, completed: true });
    const out = await svc.read('d1');
    assertEqual(out.n, 7);
    assertEqual(sm.writes.length, 0);
    assertDeepEqual(sm.getModuleState('d1'), { old: 7 });
  });

  test('ohne gespeicherten Zustand: Lesen legt die Vorgabe ab, Revision wie nach Öffnen und Verlassen', async () => {
    const { svc, sm, bus } = setup();
    const out = await svc.read('d2');
    assertEqual(out.n, 1, 'Vorgabe des Models');
    assertEqual(sm.writes.length, 1, 'die Vorgabe einmal gespeichert');
    assertEqual(sm.getModuleState('d2').n, 1);
    const afterRead = sm.getModuleRevision('d2');
    // Öffnen lädt die Vorgabe (kein Stand gespeichert), Verlassen speichert ihr toJSON().
    sm.setModuleState('d2', initialModel(Doc, null, undefined, {}).toJSON());
    assertEqual(sm.getModuleRevision('d2'), afterRead, 'Öffnen und Verlassen ändern die Revision nicht');
    noRemote(bus);
  });

  test('ohne gespeicherten Zustand im abgeschlossenen Projekt: nichts abgelegt', async () => {
    const { svc, sm } = setup({ completed: true });
    assertEqual((await svc.read('d2')).n, 1);
    assertEqual(sm.writes.length, 0);
  });

  test('unbekannte Instanz: unknown_instance', async () => {
    const { svc } = setup();
    await assertRejects(() => svc.read('nope'), /unknown_instance/);
  });
});

/** Wirft `fn` synchron, liefert den Fehler (oder null). */
function caught(fn) {
  try { fn(); } catch (e) { return e; }
  return null;
}

suite('instances.load', () => {
  test('lädt den Code des Moduls ohne Lesen; true nur, wenn es erst jetzt geladen wurde', async () => {
    const { svc, loaded, sm } = setup({ states: { d1: { n: 5 } } });
    loaded.clear();
    assertEqual(await svc.load('d1'), true);
    loaded.add('sipoc');
    assertEqual(await svc.load('d1'), false);
    assertEqual(sm.writes.length, 0, 'load schreibt nichts');
    assertEqual(caught(() => svc.readSync('d1'))?.code, undefined, 'danach liest readSync ohne not_loaded');
  });

  test('unbekannte Instanz → unknown_instance', async () => {
    const { svc } = setup();
    await assertRejects(() => svc.load('nope'), /unknown_instance/);
  });
});

suite('instances.readSync', () => {
  test('nicht geladen → not_loaded', () => {
    const { svc, loaded } = setup({ states: { d1: { n: 5 } } });
    loaded.clear();
    const err = caught(() => svc.readSync('d1'));
    assertEqual(err?.code, 'not_loaded');
  });

  test('unbekannte Instanz → unknown_instance', () => {
    const { svc } = setup();
    assertEqual(caught(() => svc.readSync('nope'))?.code, 'unknown_instance');
  });

  test('Zielform nicht eingehängt: readDetached bekommt den Leser aus createSource', () => {
    const { svc, mods, source } = setup({ states: { d1: { _schema: { version: '1.0' }, n: 5 } } });
    svc.readSync('d1', { fields: [] });
    assertTrue(mods.sipoc.reads.at(-1).data === source, 'derselbe Leser wie aus createSource');
  });

  test('Zielform nicht eingehängt: synchron, Migration wird zurückgeschrieben', () => {
    const { svc, sm } = setup({ states: { d1: { _schema: { version: '1.0' }, n: 5, zoom: 2 }, m1: { old: 7 } } });
    const out = svc.readSync('d1', { fields: [] });
    assertEqual(out.n, 5);
    assertEqual(out.double, 10);
    assertEqual('zoom' in out, false);
    assertEqual(sm.writes.length, 0);
    assertEqual(svc.readSync('m1').n, 7);
    assertEqual(sm.writes.length, 1, 'Migration einmal zurückgeschrieben');
  });

  test('abgeschlossenes Projekt: schreibt nie', () => {
    const { svc, sm } = setup({ states: { d1: { old: 7 } }, completed: true });
    assertEqual(svc.readSync('d1').n, 7);
    assertEqual(sm.writes.length, 0);
  });

  test('Zielform eingehängt: vm.read ohne Ansichtsfelder', () => {
    const vm = { model: Doc.fromJSON({ n: 4 }), read: (opts) => ({ n: 4, zoom: 3, double: 8, opts }) };
    const { svc } = setup({ live: new Map([['d1', vm]]) });
    assertDeepEqual(svc.readSync('d1', { fields: ['x'] }), { n: 4, double: 8, opts: { fields: ['x'] } });
  });

  test('im Einhängen: liest den gespeicherten Stand', () => {
    const live = new Map([['d1', { model: Doc.fromJSON({ n: 0 }), read: () => { throw new Error('vm.read unerwartet'); } }]]);
    const ws = { ...makeWorkspace(live), isPending: () => true };
    const { svc } = setup({ states: { d1: { _schema: { version: '1.0' }, n: 5 } }, workspace: ws });
    assertEqual(svc.readSync('d1').n, 5);
  });

  test('Zielform mit readStored eingehängt: readSync ruft vm.read, nicht readStored', () => {
    const vm = { model: Doc.fromJSON({ n: 4 }), read: (o) => ({ n: 4, zoom: 3, live: true, o }) };
    const readStored = () => { throw new Error('readStored unerwartet'); };
    const mod = { ...targetModule(), readStored };
    const { svc } = setup({ states: { d1: { _schema: { version: '1.0' }, n: 1 } }, modules: { sipoc: mod }, live: new Map([['d1', vm]]) });
    assertDeepEqual(svc.readSync('d1', { fields: [] }), { n: 4, live: true, o: { fields: [] } });
  });

  test('Zielform mit readStored eingehängt: read (async) ruft vm.read', async () => {
    const vm = { model: Doc.fromJSON({ n: 4 }), read: async () => ({ n: 4, live: true }) };
    const readStored = () => { throw new Error('readStored unerwartet'); };
    const mod = { ...targetModule(), readStored };
    const { svc } = setup({ states: { d1: { _schema: { version: '1.0' }, n: 1 } }, modules: { sipoc: mod }, live: new Map([['d1', vm]]) });
    assertDeepEqual(await svc.read('d1'), { n: 4, live: true });
  });

  test('Zielform mit readStored ohne Mount, aktuelle Version: readStored ohne loadDetached', () => {
    let loads = 0;
    const mod = { ...targetModule({ onLoad: () => { loads++; } }), readStored: (saved, o) => ({ stored: saved.n, zoom: 9, o }) };
    const { svc, sm } = setup({ states: { d1: { _schema: { version: '1.0' }, n: 5 } }, modules: { sipoc: mod } });
    assertDeepEqual(svc.readSync('d1', { fields: [] }), { stored: 5, o: { fields: [] } });
    assertEqual(loads, 0);
    assertEqual(sm.writes.length, 0);
  });

  test('Zielform mit readStored ohne Mount, Version 0: einmal migriert, zurückgeschrieben, dann readStored', () => {
    let loads = 0;
    let stored = 0;
    const mod = { ...targetModule({ onLoad: () => { loads++; } }), readStored: (saved) => { stored++; return { stored: saved.n }; } };
    const { svc, sm } = setup({ states: { d1: { old: 7 } }, modules: { sipoc: mod } });
    assertEqual(svc.readSync('d1').n, 7);
    assertEqual(loads, 1);
    assertEqual(stored, 0);
    assertEqual(sm.writes.length, 1);
    assertDeepEqual(svc.readSync('d1'), { stored: 7 });
    assertEqual(loads, 1, 'kein zweites Laden');
    assertEqual(sm.writes.length, 1);
  });

  test('Zielform mit readStored im Einhängen: gespeicherter Stand über readStored', () => {
    const live = new Map([['d1', { model: Doc.fromJSON({ n: 0 }), read: () => { throw new Error('vm.read unerwartet'); } }]]);
    const ws = { ...makeWorkspace(live), isPending: () => true };
    const mod = { ...targetModule(), readStored: (saved) => ({ stored: saved.n }) };
    const { svc } = setup({ states: { d1: { _schema: { version: '1.0' }, n: 5 } }, modules: { sipoc: mod }, workspace: ws });
    assertDeepEqual(svc.readSync('d1'), { stored: 5 });
  });

  test('vm.read liefert ein Promise → async_read', () => {
    const vm = { model: Doc.fromJSON({ n: 4 }), read: async () => ({ n: 4 }) };
    const { svc } = setup({ live: new Map([['d1', vm]]) });
    assertEqual(caught(() => svc.readSync('d1'))?.code, 'async_read');
  });
});

suite('instances.write', () => {
  test('ohne Mount: laden, anwenden, speichern; command:executed und data:changed', async () => {
    const { svc, sm, bus } = setup({ states: { d1: { _schema: { version: '1.0' }, n: 1 } } });
    const res = await svc.write('d1', (m) => { m.setN({ n: 9 }); return 'ok'; });
    assertDeepEqual(res, { mounted: false, result: 'ok' });
    assertEqual(sm.writes.length, 1);
    assertEqual(sm.getModuleState('d1').n, 9);
    const cmd = bus.emitted.find(([n]) => n === 'command:executed');
    assertTrue(cmd, 'command:executed fehlt');
    assertEqual(cmd[1].instanceId, 'd1');
    assertEqual(cmd[1].command, 'setN');
    assertTrue(bus.emitted.some(([n, p]) => n === 'data:changed' && p === 'module:d1'), 'data:changed fehlt');
    noRemote(bus);
  });

  test('fn gets the reader of foreign instances next to the model, mounted and detached', async () => {
    const vm = { model: Doc.fromJSON({ n: 4 }) };
    const { svc, source } = setup({ states: { d1: { n: 1 }, d2: { n: 1 } }, live: new Map([['d2', vm]]) });
    const detached = await svc.write('d1', (m, src) => src);
    const mounted = await svc.write('d2', (m, src) => src);
    assertTrue(detached.result === source, 'detached: the reader from createSource');
    assertTrue(mounted.result === source, 'mounted: the reader from createSource');
  });

  test('ohne Mount: zwischen Laden und Speichern kommt kein Mount dazwischen', async () => {
    const live = new Map();
    let liveAtWrite = null;
    const sipoc = targetModule({
      // Jedes `await` nach dem Laden gäbe diesem Mount die Gelegenheit.
      onLoad: () => queueMicrotask(() => live.set('d1', { model: Doc.fromJSON({ n: 0 }) })),
    });
    const { svc, sm } = setup({ states: { d1: { n: 1 } }, modules: { sipoc }, live });
    const orig = sm.setModuleState;
    sm.setModuleState = (id, s) => { liveAtWrite = live.has(id); orig.call(sm, id, s); };
    const res = await svc.write('d1', (m) => m.setN({ n: 3 }));
    assertEqual(res.mounted, false);
    assertEqual(liveAtWrite, false, 'Mount lag zwischen Laden und Speichern');
    assertEqual(sm.getModuleState('d1').n, 3);
  });

  test('ohne Mount: wirft fn nach einem Kommando, bleibt der gespeicherte Stand unberührt, auch die Tabellenzellen', async () => {
    // Schreibt die Zellen an Ort und Stelle, wie die Kommandos des Arbeitsblatts.
    const Grid = defineModel({ version: '1.0', fields: { grid: table() }, commands: {
      put: command({
        params: { r: number({ integer: true }), v: number() },
        run({ r, v }) { this.grid.columns[0][r] = v; markTableChanged(this, this.grid); },
      }),
    } });
    const sipoc = {
      Model: Grid,
      loadDetached: (json, ctx) => initialModel(Grid, json, undefined, ctx),
      readDetached: (model) => model.toJSON(),
    };
    const { svc, sm } = setup({ states: { d1: { _schema: { version: '1.0' }, grid: { rowCount: 2, columns: [[1, 2]] } } }, modules: { sipoc } });
    await assertRejects(() => svc.write('d1', (m) => { m.put({ r: 0, v: 5 }); throw new Error('later step failed'); }), /later step failed/);
    assertEqual(sm.writes.length, 0);
    assertDeepEqual(sm.getModuleState('d1').grid.columns, [[1, 2]], 'halb angewandte Änderung im gespeicherten Stand');
  });

  test('ohne gespeicherten Zustand: Model aus createDefault, Wert gespeichert', async () => {
    const sipoc = targetModule({ createDefault: () => Doc.fromJSON({ _schema: { version: '1.0' }, n: 42 }) });
    const { svc, sm } = setup({ modules: { sipoc } });
    await svc.write('d2', (m) => { m.setN({ n: m.n + 1 }); });
    assertEqual(sm.getModuleState('d2').n, 43);
  });

  test('abgeschlossenes Projekt: project_completed, nichts angewandt oder gespeichert', async () => {
    const { svc, sm } = setup({ states: { d1: { n: 1 } }, completed: true });
    let called = false;
    let err = null;
    try { await svc.write('d1', () => { called = true; }); } catch (e) { err = e; }
    assertEqual(err?.message, 'project_completed');
    assertEqual(err?.code, 'project_completed');
    assertEqual(called, false);
    assertEqual(sm.writes.length, 0);
    assertDeepEqual(sm.getModuleState('d1'), { n: 1 });
  });

  test('abgeschlossenes Projekt, gemountet: project_completed, das lebende Model bleibt', async () => {
    const vm = { model: Doc.fromJSON({ _schema: { version: '1.0' }, n: 1 }) };
    const { svc } = setup({ live: new Map([['d1', vm]]), completed: true });
    let err = null;
    try { await svc.write('d1', (m) => m.setN({ n: 5 })); } catch (e) { err = e; }
    assertEqual(err?.code, 'project_completed');
    assertEqual(vm.model.n, 1);
  });

  test('gemountet: fn bekommt vm.model, der Dienst speichert nicht selbst', async () => {
    const vm = { model: Doc.fromJSON({ n: 1 }) };
    const { svc, sm } = setup({ live: new Map([['d1', vm]]) });
    const res = await svc.write('d1', (m) => { m.setN({ n: 6 }); return m; });
    assertEqual(res.mounted, true);
    assertEqual(res.result, vm.model);
    assertEqual(vm.model.n, 6);
    assertEqual(sm.writes.length, 0);
  });

  test('während des Mounts: wartet, schreibt ins lebende Model, das erste Speichern behält den Wert', async () => {
    const bus = makeBus();
    const sm = makeState({ phases: PHASES(), states: { d1: { n: 1 } }, bus });
    const ws = Object.create(Workspace.prototype);
    ws._instances = new Map();
    ws._containers = new Map();
    ws._pending = new Map();
    ws._stateManager = sm;
    const vm = { model: Doc.fromJSON({ n: 1 }) };
    let finish;
    ws._pending.set('d1', new Promise((resolve) => {
      finish = () => {
        ws._instances.set('d1', { getActionData: () => vm, getState: () => vm.model.toJSON() });
        ws._containers.set('d1', { isConnected: true });
        ws._pending.delete('d1');
        resolve();
      };
    }));
    const svc = createInstances({
      stateManager: sm, moduleRegistry: { loadModule: async () => targetModule() },
      workspace: ws, eventBus: bus, createSource: () => ({ read: () => ({}), list: () => [] }),
    });
    const pending = svc.write('d1', (m) => m.setN({ n: 8 }));
    await new Promise((r) => setTimeout(r, 0));
    assertEqual(sm.writes.length, 0, 'während des Mounts nichts in den Speicher');
    finish();
    const res = await pending;
    assertEqual(res.mounted, true);
    assertEqual(vm.model.n, 8);
    ws._persistAllModuleStates();
    assertEqual(sm.getModuleState('d1').n, 8);
    noRemote(bus);
  });

  test('Instanz einer anderen Phase: Schreiben speichert, ein späteres Speichern aller Instanzen überschreibt nicht', async () => {
    const bus = makeBus();
    const sm = makeState({ phases: PHASES(), states: { d1: { _schema: { version: '1.0' }, n: 1, zoom: 1 } }, bus });
    const ws = Object.create(Workspace.prototype);
    ws._stateManager = sm;
    ws._pending = new Map();
    // Wie nach `_showPhase`: die Hülle ist gelöst, Alpine hat die Komponente
    // abgeräumt — `$data` ist leer, `getState()` liefert null.
    ws._containers = new Map([['d1', { isConnected: false }]]);
    ws._instances = new Map([['d1', { getActionData: () => ({}), getState: () => null }]]);
    const svc = createInstances({
      stateManager: sm, moduleRegistry: { loadModule: async () => targetModule() },
      workspace: ws, eventBus: bus, createSource: () => ({ read: () => ({}), list: () => [] }),
    });
    const res = await svc.write('d1', (m) => m.setN({ n: 9 }));
    assertEqual(res.mounted, false);
    ws._persistAllModuleStates();
    assertEqual(sm.getModuleState('d1').n, 9);
    noRemote(bus);
  });
});

suite('instances.read: redact (B6)', () => {
  const hide = (s) => ('n' in s ? { ...s, n: -1 } : s);
  test('nicht gemountet: read und readSync maskieren, gespeicherter Stand bleibt', async () => {
    const saved = { _schema: { version: '1.0' }, n: 5 };
    const { svc, sm } = setup({ states: { d1: saved }, redactors: { sipoc: hide } });
    assertEqual((await svc.read('d1')).n, -1);
    assertEqual(svc.readSync('d1').n, -1);
    assertEqual(sm.getModuleState('d1').n, 5, 'Speicher ungekürzt');
  });

  test('gemountet: vm.read maskiert', async () => {
    const vm = { model: Doc.fromJSON({ n: 4 }), read: () => ({ n: 4 }) };
    const { svc } = setup({ live: new Map([['d1', vm]]), redactors: { sipoc: hide } });
    assertDeepEqual(await svc.read('d1'), { n: -1 });
  });

  test('ohne Haken: unverändert', async () => {
    const { svc } = setup({ states: { d1: { _schema: { version: '1.0' }, n: 5 } } });
    assertEqual((await svc.read('d1')).n, 5);
  });
});
