/**
 * StateManager and LocalAdapter when saving does not work: failed imports,
 * full or blocked storage, and two tabs with the same project. DOM-free; the
 * IndexedDB functions are replaced by a store in memory that can fail and that
 * two adapters ("tabs") share.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue, beforeEach, afterEach } from '../../test-utils.js';
import { EventBus } from '../../../js/core/event-bus.js';
import { StateManager } from '../../../js/core/state-manager.js';
import { LocalAdapter } from '../../../js/core/storage/local-adapter.js';
import { mergeSettings } from '../../../js/core/storage/merge-settings.js';
import { writeAll } from '../../../js/core/storage/local-store.js';
import { VERSION } from '../../../js/core/version.js';
import { stripPatch } from '../../../js/core/version-utils.js';

const PREFIX = 'safety_test_';
const SETTINGS = `dmike_v${stripPatch(VERSION)}_settings`;
const storageProto = () => Object.getPrototypeOf(localStorage);
const realSet = storageProto().setItem;

/** localStorage refuses every write whose key matches. */
function refuse(matches) {
  storageProto().setItem = function setItem(key, value) {
    if (matches(String(key))) throw new DOMException('full', 'QuotaExceededError');
    return realSet.call(this, key, value);
  };
}
const accept = () => { storageProto().setItem = realSet; };

/** Module states in memory, with the interface of idb-store.js. */
function memoryIdb() {
  const db = { states: new Map(), fail: false, full: false };
  const project = (id) => {
    if (!db.states.has(id)) db.states.set(id, new Map());
    return db.states.get(id);
  };
  const guard = () => { if (db.fail) throw new DOMException('full', 'QuotaExceededError'); };
  const apply = (id, { puts = new Map(), deletes = [] }) => {
    for (const [k, v] of puts) project(id).set(k, structuredClone(v));
    for (const k of deletes) project(id).delete(k);
  };
  db.api = {
    openDB: async () => ({}),
    idbGetAllForProject: async (id) => { guard(); return new Map(structuredClone([...project(id)])); },
    idbBatch: async (id, batch) => { guard(); if (db.full) throw new DOMException('full', 'QuotaExceededError'); apply(id, batch); },
    // Like the real one: the write is issued at once, a full storage aborts it later.
    idbBatchSync: (id, batch, onSettled) => {
      if (db.fail) return false;
      const { full } = db;
      if (!full) apply(id, batch);
      queueMicrotask(() => onSettled(full ? new DOMException('full', 'QuotaExceededError') : null));
      return true;
    },
    idbDeleteAllForProject: async (id) => { db.states.delete(id); },
    idbReplaceProjects: async (projects, beforeCommit) => {
      guard();
      beforeCommit();
      for (const [id, states] of projects) db.states.set(id, new Map(Object.entries(structuredClone(states))));
    },
  };
  return db;
}

/** A tab: its own StateManager and adapter on the shared storage. */
async function openTab(db) {
  const bus = new EventBus();
  const adapter = new LocalAdapter(PREFIX, db.api);
  const sm = new StateManager(bus, adapter);
  await sm.load();
  const events = [];
  bus.on('storage:status', (s) => events.push(s));
  return { sm, bus, adapter, events };
}

/** What both stores hold, for "nothing changed" checks. */
const snapshot = (db) => JSON.stringify([
  Object.keys(localStorage).filter((k) => k.startsWith(PREFIX) || k === SETTINGS).sort().map((k) => [k, localStorage.getItem(k)]),
  [...db.states].map(([id, m]) => [id, [...m]]),
]);

const clear = () => {
  accept();
  for (const k of Object.keys(localStorage)) if (k.startsWith(PREFIX) || k === SETTINGS) localStorage.removeItem(k);
};

const fileWith = (text, more = {}) => JSON.stringify({
  appVersion: VERSION, projectMeta: { name: 'Imported', cycle: 'dmaic' },
  phases: { define: [{ instanceId: 'i1', moduleId: 'sipoc' }] }, moduleStates: { i1: { text } }, ...more,
});

/** What the browser does on closing: the unload flush comes before the question. */
function asksOnClose({ sm, adapter }) {
  sm.flushPendingWork();
  adapter.flushSync();
  return sm.hasUnsavedEdits();
}

async function rejection(promise) {
  try { await promise; return null; } catch (err) { return err; }
}

suite('writeAll', () => {
  beforeEach(clear);
  afterEach(clear);

  test('puts back every key when one write fails', () => {
    localStorage.setItem(`${PREFIX}a`, 'old');
    refuse((k) => k === `${PREFIX}c`);
    let threw = false;
    try { writeAll([[`${PREFIX}a`, 'new'], [`${PREFIX}b`, 'new'], [`${PREFIX}c`, 'new']]); } catch { threw = true; }
    assertTrue(threw);
    assertEqual(localStorage.getItem(`${PREFIX}a`), 'old');
    assertEqual(localStorage.getItem(`${PREFIX}b`), null);
  });

  test('a storage that takes no write at all keeps its values', () => {
    localStorage.setItem(`${PREFIX}a`, 'old');
    refuse(() => true);
    try { writeAll([[`${PREFIX}a`, 'new']]); } catch { /* expected */ }
    assertEqual(localStorage.getItem(`${PREFIX}a`), 'old');
  });
});

suite('mergeSettings', () => {
  test('keeps what another tab changed, writes what this tab changed', () => {
    assertDeepEqual(
      mergeSettings({ theme: 'light', language: 'de' }, { theme: 'light', language: 'en' }, { theme: 'dark', language: 'de' }),
      { theme: 'dark', language: 'en' },
    );
  });

  test('merges nested settings and removes what this tab removed', () => {
    assertDeepEqual(
      mergeSettings({ g: { a: 1, b: 1 }, x: 1 }, { g: { a: 2, b: 1 } }, { g: { a: 1, b: 3 }, x: 1 }),
      { g: { a: 2, b: 3 } },
    );
  });

  test('without stored settings everything is written', () => {
    assertDeepEqual(mergeSettings({ a: 1 }, { a: 1 }, null), { a: 1 });
  });
});

suite('Import: all or nothing', () => {
  let db; let tab;
  beforeEach(async () => {
    clear();
    db = memoryIdb();
    tab = await openTab(db);
    tab.sm.set('phases.define', [{ instanceId: 'i1', moduleId: 'sipoc' }]);
    tab.sm.setModuleState('i1', { text: 'mine' });
    tab.sm.save();
    await tab.sm.flushNow();
  });
  afterEach(clear);

  /** Import must fail with `code` and change nothing. */
  async function expectUntouched(run, code) {
    let discarded = 0;
    tab.bus.on('project:before-import', () => { discarded += 1; });
    const stored = snapshot(db);
    const memory = JSON.stringify(tab.sm._state);
    const err = await rejection(run());
    accept();
    db.fail = false;
    assertEqual(err?.code, code);
    assertEqual(snapshot(db), stored, 'storage unchanged');
    assertEqual(JSON.stringify(tab.sm._state), memory, 'memory unchanged');
    assertDeepEqual(tab.sm.getModuleState('i1'), { text: 'mine' });
    assertEqual(discarded, 0, 'open modules keep their edits');
  }

  test('a file that is no export', () => expectUntouched(() => tab.sm.importJSON('{}'), 'notExport'));

  test('module states cannot be stored', () => {
    db.fail = true;
    return expectUntouched(() => tab.sm.importJSON(fileWith('file')), 'notStored');
  });

  test('project data cannot be stored', () => {
    refuse((k) => k.endsWith('_dashboard') || k.endsWith('_chartEdits'));
    return expectUntouched(() => tab.sm.importJSON(fileWith('file', { chartEdits: { i1: {} } })), 'notStored');
  });

  test('all projects: one invalid project rejects the file', () => expectUntouched(
    () => tab.sm.importAllJSON(JSON.stringify({ appVersion: VERSION, settings: { theme: 'dark' }, projects: [JSON.parse(fileWith('a')), 5] })),
    'notExport',
  ));

  test('all projects: full storage leaves no settings, projects or entries behind', () => {
    refuse((k) => k.endsWith('_dashboard'));
    return expectUntouched(
      () => tab.sm.importAllJSON(JSON.stringify({ appVersion: VERSION, settings: { theme: 'dark' }, projects: [JSON.parse(fileWith('a'))] })),
      'notStored',
    );
  });

  test('after a failed import, edits are saved as before', async () => {
    db.fail = true;
    const importing = rejection(tab.sm.importJSON(fileWith('file')));
    tab.sm.setModuleState('i1', { text: 'edited meanwhile' });
    await importing;
    db.fail = false;
    await tab.sm.flushNow();
    assertDeepEqual(db.states.get(tab.sm.getActiveProjectId()).get('i1'), { text: 'edited meanwhile' });
  });

  test('a good file replaces the project, including modules it does not contain', async () => {
    tab.sm.setModuleState('i2', { text: 'gone' });
    await tab.sm.flushNow();
    await tab.sm.importJSON(fileWith('file'));
    assertDeepEqual([...db.states.get(tab.sm.getActiveProjectId())], [['i1', { text: 'file' }]]);
    const again = await openTab(db);
    assertEqual(again.sm.get('projectMeta.name'), 'Imported');
    assertEqual(again.sm.getProjects()[0].name, 'Imported');
  });

  test('all projects: imported settings are not overwritten when the page unloads', async () => {
    await tab.sm.importAllJSON(JSON.stringify({ appVersion: VERSION, settings: { theme: 'dark' }, projects: [JSON.parse(fileWith('a'))] }));
    tab.sm.save();
    assertEqual(JSON.parse(localStorage.getItem(SETTINGS)).theme, 'dark');
    assertEqual(tab.sm.getProjects().length, 2);
  });
});

suite('Storage full or unavailable', () => {
  let db; let tab;
  beforeEach(async () => { clear(); db = memoryIdb(); tab = await openTab(db); });
  afterEach(clear);

  test('reported once, work goes on in memory, gone after the next successful save', async () => {
    refuse(() => true);
    tab.sm.set('projectMeta.name', 'A');
    tab.sm.save();
    tab.sm.set('projectMeta.name', 'B');
    tab.sm.save();
    assertDeepEqual(tab.events.map((e) => e.unsaved), [true]);
    assertEqual(tab.sm.get('projectMeta.name'), 'B');
    accept();
    tab.sm.save();
    assertDeepEqual(tab.events.map((e) => e.unsaved), [true, false]);
    assertEqual((await openTab(db)).sm.get('projectMeta.name'), 'B');
  });

  test('module states are kept and written once IndexedDB works again', async () => {
    db.fail = true;
    tab.sm.setModuleState('i1', { text: 'old' });
    await tab.sm.flushNow();
    tab.sm.setModuleState('i1', { text: 'new' });
    await tab.sm.flushNow();
    assertEqual(tab.sm.getStorageStatus().unsaved, true);
    db.fail = false;
    await tab.sm.flushNow();
    assertEqual(tab.sm.getStorageStatus().unsaved, false);
    assertDeepEqual(db.states.get(tab.sm.getActiveProjectId()).get('i1'), { text: 'new' });
  });

  test('an old write that fails late does not replace the newer one', async () => {
    const id = tab.sm.getActiveProjectId();
    const { idbBatch } = tab.adapter._idb;
    let failFirst;
    tab.adapter._idb.idbBatch = () => new Promise((_, reject) => { failFirst = reject; });
    tab.sm.setModuleState('i1', { text: 'old' });
    await Promise.resolve();
    tab.adapter._idb.idbBatch = idbBatch;
    tab.sm.setModuleState('i1', { text: 'new' });
    const flushed = tab.adapter.flush();
    failFirst(new Error('late'));
    await flushed;
    await tab.sm.flushNow();
    assertDeepEqual(db.states.get(id).get('i1'), { text: 'new' });
    assertEqual(tab.sm.getStorageStatus().unsaved, false);
  });

  test('a project this tab deleted leaves nothing behind', async () => {
    const first = tab.sm.getActiveProjectId();
    tab.sm.createProject('Second');
    await tab.sm.deleteProject(first);
    tab.sm.setModuleState('i1', { text: 'late' });
    tab.sm.save();
    await tab.sm.flushNow();
    assertEqual(Object.keys(localStorage).filter((k) => k.startsWith(`${PREFIX}p_${first}`)).length, 0);
    assertEqual(db.states.has(first), false);
    assertEqual(tab.sm.getStorageStatus().conflict, null);
  });

  test('changing to another project and back loses nothing', async () => {
    const first = tab.sm.getActiveProjectId();
    refuse(() => true);
    db.fail = true;
    tab.sm.set('projectMeta.name', 'Unsaved');
    tab.sm.setModuleState('i1', { text: 'unsaved' });
    const second = tab.sm.createProject('Second');
    await tab.sm.switchProject(second);
    assertEqual(tab.sm.get('projectMeta.name'), 'Second');
    const all = JSON.parse(await tab.sm.exportAllJSON());
    assertDeepEqual(all.projects.map((p) => p.projectMeta.name), ['Unsaved', 'Second']);
    assertDeepEqual(all.projects[0].moduleStates, { i1: { text: 'unsaved' } });
    await tab.sm.switchProject(first);
    assertEqual(tab.sm.get('projectMeta.name'), 'Unsaved');
    assertDeepEqual(tab.sm.getModuleState('i1'), { text: 'unsaved' });
  });

  test('an edit made while the project changes is stored and then forgotten', async () => {
    const first = tab.sm.getActiveProjectId();
    const switched = tab.sm.switchProject(tab.sm.createProject('Second'));
    tab.sm.setModuleState('i1', { text: 'late' });
    tab.sm.set('projectMeta.name', 'Late');
    await switched;
    await tab.sm.flushNow();
    assertDeepEqual(db.states.get(first).get('i1'), { text: 'late' });
    assertEqual(JSON.parse(localStorage.getItem(`${PREFIX}p_${first}_projectMeta`)).name, 'Late');
    assertEqual(asksOnClose(tab), false);
  });

  test('a project left unsaved is written by the retry', async () => {
    const first = tab.sm.getActiveProjectId();
    refuse(() => true);
    tab.sm.set('projectMeta.name', 'Unsaved');
    await tab.sm.switchProject(tab.sm.createProject('Second'));
    accept();
    await tab.sm.retrySaving();
    assertEqual(tab.sm.getStorageStatus().unsaved, false);
    assertEqual(JSON.parse(localStorage.getItem(`${PREFIX}p_${first}_projectMeta`)).name, 'Unsaved');
    assertEqual((await openTab(db)).sm.getProjects().length, 2);
  });

  test('a project left unsaved stays in memory until its modules are stored too', async () => {
    const first = tab.sm.getActiveProjectId();
    db.fail = true;
    tab.sm.setModuleState('i1', { text: 'unsaved' });
    await tab.sm.switchProject(tab.sm.createProject('Second'));
    await tab.sm.retrySaving();
    await tab.sm.switchProject(first);
    assertDeepEqual(tab.sm.getModuleState('i1'), { text: 'unsaved' });
  });

  test('the notice goes away when nothing was stored that could not be read', async () => {
    db.fail = true;
    const other = await openTab(db);
    assertEqual(other.sm.getStorageStatus().unsaved, true);
    db.fail = false;
    await other.sm.retrySaving();
    assertEqual(other.sm.getStorageStatus().unsaved, false);
  });

  test('module states that could not be read are never overwritten', async () => {
    tab.sm.setModuleState('i1', { text: 'stored' });
    await tab.sm.flushNow();
    db.fail = true;
    const other = await openTab(db);
    db.fail = false;
    assertEqual(other.sm.getStorageStatus().unsaved, true);
    other.sm.setModuleState('i1', { text: '' });
    await other.sm.flushNow();
    assertDeepEqual(db.states.get(tab.sm.getActiveProjectId()).get('i1'), { text: 'stored' });
  });

  for (const mode of ['full', 'fail']) {
    test(`closing the page asks when only IndexedDB refuses writes (${mode})`, async () => {
      db[mode] = true;
      tab.sm.setModuleState('i1', { text: 'unsaved' });
      tab.sm.save();
      await tab.sm.flushNow();
      assertEqual(asksOnClose(tab), true);
      await tab.sm.flushNow(); // the user stays
      db[mode] = false;
      await tab.sm.retrySaving();
      assertEqual(asksOnClose(tab), false);
    });
  }

  test('an aborted write counts as failed even without an error object', async () => {
    tab.adapter._idb.idbBatch = () => Promise.reject(null);
    tab.sm.setModuleState('i1', { text: 'unsaved' });
    await tab.sm.flushNow();
    assertEqual(tab.sm.getStorageStatus().unsaved, true);
  });

  test('the old model keys stay until the modules that adopted them are stored', async () => {
    const id = tab.sm.getActiveProjectId();
    tab.sm.set('phases.analyze', [{ instanceId: 'r1', moduleId: 'regression' }]);
    tab.sm.setModuleState('r1', { savedModelId: 'm1' });
    tab.sm.save();
    await tab.sm.flushNow();
    const key = `${PREFIX}p_${id}_models`;
    localStorage.setItem(key, JSON.stringify({ m1: { id: 'm1', name: 'M', createdFromInstanceId: 'r1' } }));
    db.full = true;
    const other = await openTab(db);
    assertEqual(asksOnClose(other), true);
    other.sm.save();
    assertTrue(localStorage.getItem(key) !== null);
  });

  test('a state that JSON cannot express does not hold up the others', async () => {
    const circular = { text: 'circular' };
    circular.self = circular;
    tab.sm.setModuleState('i1', { text: 'good' });
    tab.sm.setModuleState('i2', circular);
    await tab.sm.flushNow();
    assertDeepEqual(db.states.get(tab.sm.getActiveProjectId()).get('i1'), { text: 'good' });
    assertEqual(tab.sm.getStorageStatus().unsaved, false);
  });

  test('a failed import keeps a project another tab created meanwhile', async () => {
    tab.sm.save();
    let started;
    const transactionStarted = new Promise(resolve => { started = resolve; });
    let fail;
    tab.adapter._idb.idbReplaceProjects = (_projects, beforeCommit) => new Promise((_, reject) => {
      beforeCommit();
      fail = reject;
      started();
    });
    const file = JSON.stringify({ appVersion: VERSION, projects: [{ projectMeta: { name: 'Imported' }, phases: {} }] });
    const result = rejection(tab.sm.importAllJSON(file));
    await Promise.race([transactionStarted, result.then(error => { throw error ?? new Error('Expected a pending import'); })]);
    const other = await openTab(db);
    other.sm.createProject('From the other tab');
    fail(new Error('commit'));
    assertEqual((await result)?.code, 'notStored');
    assertDeepEqual((await openTab(db)).sm.getProjects().map((p) => p.name).slice(1), ['From the other tab']);
  });

  test('the app starts when localStorage cannot even be read', async () => {
    const proto = storageProto();
    const realGet = proto.getItem;
    proto.getItem = () => { throw new DOMException('blocked', 'SecurityError'); };
    refuse(() => true);
    try {
      const blocked = await openTab(memoryIdb());
      blocked.sm.set('projectMeta.name', 'In memory');
      blocked.sm.save();
      assertEqual(blocked.sm.get('projectMeta.name'), 'In memory');
      assertEqual(blocked.sm.getStorageStatus().unsaved, true);
      assertEqual(blocked.sm.getStorageStatus().conflict, null);
    } finally { proto.getItem = realGet; }
  });
});

suite('Module states could not be read on opening', () => {
  let db; let tab; let other; let id;
  beforeEach(async () => {
    clear();
    db = memoryIdb();
    tab = await openTab(db);
    id = tab.sm.getActiveProjectId();
    tab.sm.setModuleState('i1', { text: 'stored' });
    tab.sm.setModuleState('i2', { text: 'stored too' });
    tab.sm.save();
    await tab.sm.flushNow();
    db.fail = true;
    other = await openTab(db);
    db.fail = false;
    other.sm.setModuleState('i1', { text: '' }); // the workspace writes what opened empty
  });
  afterEach(clear);

  test('this version cannot replace the stored one', async () => {
    tab.sm.setModuleState('i1', { text: 'newer' });
    await tab.sm.flushNow();
    assertEqual(other.sm.getStorageStatus().conflict, 'changed');
    assertEqual((await rejection(other.sm.keepThisVersion()))?.code, 'partlyLoaded');
    assertDeepEqual([...db.states.get(id)], [['i1', { text: 'newer' }], ['i2', { text: 'stored too' }]]);
  });

  test('the export holds the stored version and this tab\'s', async () => {
    const { projects } = JSON.parse(await other.sm.exportAllJSON());
    assertDeepEqual(projects.map((p) => p.moduleStates),
      [{ i1: { text: 'stored' }, i2: { text: 'stored too' } }, { i1: { text: '' } }]);
    assertTrue(projects[0].projectMeta.name !== projects[1].projectMeta.name);
    assertEqual(other.sm.isExportIncomplete(), false);
  });

  test('an export without the stored states says so', async () => {
    db.fail = true;
    assertEqual(JSON.parse(await other.sm.exportAllJSON()).projects.length, 1);
    assertEqual(other.sm.isExportIncomplete(), true);
  });

  test('a single export says that it is incomplete', () => {
    other.sm.exportJSON();
    assertEqual(other.sm.isExportIncomplete(), true);
    tab.sm.exportJSON();
    assertEqual(tab.sm.isExportIncomplete(), false);
  });
});

suite('The same project in two tabs', () => {
  let db; let a; let b;
  beforeEach(async () => {
    clear();
    db = memoryIdb();
    a = await openTab(db);
    a.sm.set('projectMeta.name', 'Start');
    a.sm.setModuleState('i1', { text: 'start' });
    a.sm.save();
    await a.sm.flushNow();
    b = await openTab(db);
  });
  afterEach(clear);

  const storedText = () => db.states.get(a.sm.getActiveProjectId()).get('i1')?.text;

  test('the outdated tab stops writing and reports it once', async () => {
    a.sm.setModuleState('i1', { text: 'from A' });
    await a.sm.flushNow();
    b.sm.set('projectMeta.name', 'From B');
    b.sm.setModuleState('i1', { text: 'from B' });
    b.sm.save();
    await b.sm.flushNow();
    assertEqual(storedText(), 'from A');
    assertEqual(JSON.parse(localStorage.getItem(`${PREFIX}p_${a.sm.getActiveProjectId()}_projectMeta`)).name, 'Start');
    assertDeepEqual(b.events.map((e) => e.conflict), ['changed']);
    assertEqual(a.events.length, 0);
    assertDeepEqual(b.sm.getModuleState('i1'), { text: 'from B' }, 'the edit stays in memory');
  });

  test('a storage event reports it before the tab writes anything', async () => {
    a.sm.set('projectMeta.name', 'From A');
    a.sm.save();
    b.adapter.onStorageEvent(`${PREFIX}p_${a.sm.getActiveProjectId()}_rev`);
    assertEqual(b.sm.getStorageStatus().conflict, 'changed');
    assertEqual(b.sm.hasUnsavedEdits(), false, 'B itself changed nothing');
  });

  test('saving without a change does not disturb the other tab', async () => {
    a.sm.setModuleState('i1', { text: 'start' });
    a.sm.set('settings.theme', 'dark');
    a.sm.save();
    await a.sm.flushNow();
    b.sm.setModuleState('i1', { text: 'from B' });
    await b.sm.flushNow();
    assertEqual(storedText(), 'from B');
    assertEqual(b.events.length, 0);
  });

  // What is stored is compared with an own copy, not with the object
  // getModuleState hands out: a writer into that object must not hide its change.
  for (const [when, setup] of /** @type {const} */ ([
    ['loaded', async () => {}],
    ['saved', async () => { a.sm.setModuleState('i1', { text: 'start', cells: [[1, 2]] }); await a.sm.flushNow(); b = await openTab(db); }],
  ])) {
    test(`a ${when} state changed in place and saved is noticed by the other tab`, async () => {
      if (when === 'loaded') a = await openTab(db);
      await setup();
      const read = a.sm.getModuleState('i1');
      read.text = 'changed in place';
      a.sm.setModuleState('i1', read);
      await a.sm.flushNow();
      b.sm.setModuleState('i1', { text: 'from B' });
      await b.sm.flushNow();
      assertEqual(storedText(), 'changed in place', 'B did not overwrite it');
      assertDeepEqual(b.events.map((e) => e.conflict), ['changed']);
    });
  }

  test('one changed cell makes a new revision, an equal state in new objects does not', async () => {
    const key = `${PREFIX}p_${a.sm.getActiveProjectId()}_rev`;
    const sheet = (last) => ({ cells: [[...Array(500).fill(1), last]], note: undefined });
    a.sm.setModuleState('i1', sheet(1));
    await a.sm.flushNow();
    const rev = localStorage.getItem(key);
    a.sm.setModuleState('i1', sheet(1));
    await a.sm.flushNow();
    assertEqual(localStorage.getItem(key), rev);
    a.sm.setModuleState('i1', sheet(2));
    await a.sm.flushNow();
    assertTrue(localStorage.getItem(key) !== rev);
  });

  test('after a failed write the same state still counts as an edit', async () => {
    const key = `${PREFIX}p_${a.sm.getActiveProjectId()}_rev`;
    db.fail = true;
    a.sm.setModuleState('i1', { text: 'edit' });
    await a.sm.flushNow();
    assertEqual(a.sm.hasUnsavedEdits(), true);
    db.fail = false;
    const rev = localStorage.getItem(key);
    await a.sm.flushNow();
    assertEqual(storedText(), 'edit');
    assertTrue(localStorage.getItem(key) !== rev, 'the write that succeeds is announced');
    assertEqual(a.sm.hasUnsavedEdits(), false);
  });

  test('keeping this version overwrites the other one completely', async () => {
    a.sm.setModuleState('i2', { text: 'only in A' });
    await a.sm.flushNow();
    b.sm.setModuleState('i1', { text: 'from B' });
    await b.sm.flushNow();
    await b.sm.keepThisVersion();
    assertEqual(b.sm.getStorageStatus().conflict, null);
    assertDeepEqual([...db.states.get(a.sm.getActiveProjectId())], [['i1', { text: 'from B' }]]);
    a.sm.setModuleState('i1', { text: 'A again' });
    await a.sm.flushNow();
    assertEqual(storedText(), 'from B');
    assertEqual(a.sm.getStorageStatus().conflict, 'changed', 'now A is outdated');
  });

  test('a failed attempt to keep this version changes nothing', async () => {
    a.sm.setModuleState('i1', { text: 'from A' });
    await a.sm.flushNow();
    b.sm.setModuleState('i1', { text: 'from B' });
    await b.sm.flushNow();
    db.fail = true;
    assertTrue(await rejection(b.sm.keepThisVersion()));
    db.fail = false;
    assertEqual(b.sm.getStorageStatus().conflict, 'changed');
    assertEqual(storedText(), 'from A');
    assertDeepEqual(b.sm.getModuleState('i1'), { text: 'from B' });
  });

  test('different projects do not touch each other', async () => {
    await b.sm.switchProject(b.sm.createProject('Other'));
    b.sm.set('projectMeta.name', 'Other 2');
    b.sm.save();
    a.sm.setModuleState('i1', { text: 'from A' });
    a.sm.save();
    await a.sm.flushNow();
    assertEqual(a.events.length + b.events.length, 0);
    assertEqual(a.sm.getProjects().map((p) => p.name).join(), 'Start,Other 2');
  });

  test('a project another tab dropped from an old copy of the list is listed again', async () => {
    const before = localStorage.getItem(`${PREFIX}projects`);
    const id = b.sm.createProject('Other');
    await b.sm.switchProject(id);
    b.sm.set('projectMeta.name', 'Other 2');
    b.sm.save();
    // Tabs run in separate processes: A has not seen B's list yet and stores its own.
    localStorage.setItem(`${PREFIX}projects`, before);
    b.adapter.onStorageEvent(`${PREFIX}projects`);
    assertEqual(b.sm.getStorageStatus().conflict, null);
    assertEqual(b.events.length, 0);
    assertEqual(a.sm.getProjects().map((p) => p.name).join(), 'Start,Other 2');
  });

  test('a new project without edits is listed again too', async () => {
    const before = localStorage.getItem(`${PREFIX}projects`);
    await b.sm.switchProject(b.sm.createProject('Other'));
    localStorage.setItem(`${PREFIX}projects`, before);
    b.adapter.onStorageEvent(`${PREFIX}projects`);
    assertEqual(b.sm.getStorageStatus().conflict, null);
    assertEqual(a.sm.getProjects().map((p) => p.name).join(), 'Start,Other');
  });

  test('a new project without edits that another tab deletes counts as deleted', async () => {
    const id = b.sm.createProject('Other');
    await b.sm.switchProject(id);
    await a.sm.deleteProject(id);
    b.adapter.onStorageEvent(`${PREFIX}projects`);
    assertEqual(b.sm.getStorageStatus().conflict, 'deleted');
  });

  test('a save that changes nothing in the project list does not write it', () => {
    let writes = 0;
    a.sm.save();
    refuse((k) => { if (k === `${PREFIX}projects`) writes++; return false; });
    a.sm.save();
    accept();
    assertEqual(writes, 0);
  });

  test('changing the project in the outdated tab keeps its edits', async () => {
    const id = a.sm.getActiveProjectId();
    a.sm.setModuleState('i1', { text: 'from A' });
    await a.sm.flushNow();
    b.sm.setModuleState('i1', { text: 'from B' });
    await b.sm.switchProject(b.sm.createProject('Other'));
    assertEqual(b.sm.getStorageStatus().conflict, null);
    await b.sm.switchProject(id);
    assertDeepEqual(b.sm.getModuleState('i1'), { text: 'from B' });
    assertEqual(b.sm.getStorageStatus().conflict, 'changed');
    assertEqual(storedText(), 'from A');
  });

  test('a project deleted in another tab can be kept', async () => {
    const id = a.sm.getActiveProjectId();
    await a.sm.switchProject(a.sm.createProject('Other'));
    await a.sm.deleteProject(id);
    b.sm.set('projectMeta.name', 'Rescued');
    b.sm.save();
    assertEqual(b.sm.getStorageStatus().conflict, 'deleted');
    await b.sm.keepThisVersion();
    assertEqual(b.sm.getStorageStatus().conflict, null);
    assertEqual(a.sm.getProjects().map((p) => p.name).join(), 'Other,Rescued');
  });

  test('a project deleted here and kept in the other tab can be edited here again', async () => {
    const id = a.sm.getActiveProjectId();
    await a.sm.switchProject(a.sm.createProject('Other'));
    await a.sm.deleteProject(id);
    await b.sm.keepThisVersion();
    await a.sm.switchProject(id);
    a.sm.setModuleState('i1', { text: 'A again' });
    a.sm.set('projectMeta.name', 'A again');
    a.sm.save();
    await a.sm.flushNow();
    assertEqual(db.states.get(id).get('i1').text, 'A again');
    assertEqual(JSON.parse(localStorage.getItem(`${PREFIX}p_${id}_projectMeta`)).name, 'A again');
  });

  test('edits in a project deleted elsewhere stay reachable after leaving it', async () => {
    const id = a.sm.getActiveProjectId();
    const other = a.sm.createProject('Other');
    await a.sm.switchProject(other);
    await a.sm.deleteProject(id);
    b.sm.setModuleState('i1', { text: 'from B' });
    const exported = async () => JSON.parse(await b.sm.exportAllJSON()).projects.map((p) => p.moduleStates.i1?.text);
    assertDeepEqual(await exported(), [undefined, 'from B'], 'while it is open');
    await b.sm.switchProject(other);
    assertDeepEqual(await exported(), [undefined, 'from B'], 'after leaving it');
    assertTrue(b.sm.getProjects().some((p) => p.id === id));
    b.sm.createProject('Third'); // writes the registry
    assertEqual(a.sm.getProjects().some((p) => p.id === id), false, 'only this tab still knows it');
    await b.sm.switchProject(id);
    assertDeepEqual(b.sm.getModuleState('i1'), { text: 'from B' });
    assertEqual(b.sm.getStorageStatus().conflict, 'deleted');
    await b.sm.keepThisVersion();
    assertEqual(a.sm.getProjects().some((p) => p.id === id), true);
  });

  test('a project deleted elsewhere without edits here is gone after leaving it', async () => {
    const id = a.sm.getActiveProjectId();
    const other = a.sm.createProject('Other');
    await a.sm.switchProject(other);
    await a.sm.deleteProject(id);
    await b.sm.switchProject(other);
    assertEqual(b.sm.getProjects().some((p) => p.id === id), false);
    assertEqual(asksOnClose(b), false);
  });

  test('leaving an outdated project without edits never writes it back', async () => {
    const id = a.sm.getActiveProjectId();
    a.sm.setModuleState('i1', { text: 'from A' });
    await a.sm.flushNow();
    b.sm.setModuleState('i1', { text: 'start' }); // rewritten by the workspace, not edited
    await b.sm.switchProject(b.sm.createProject('Other'));
    await b.sm.flushNow();
    assertEqual(db.states.get(id).get('i1').text, 'from A');
    await b.sm.switchProject(id);
    assertDeepEqual(b.sm.getModuleState('i1'), { text: 'from A' });
    assertEqual(b.sm.getStorageStatus().conflict, null);
  });

  test('a closed project can be completed although another tab changed it', async () => {
    const id = a.sm.getActiveProjectId();
    await b.sm.switchProject(b.sm.createProject('Other'));
    a.sm.setModuleState('i1', { text: 'from A' });
    await a.sm.flushNow();
    b.sm.setProjectStatus(id, 'completed');
    assertEqual(a.sm.getProjects().find((p) => p.id === id).status, 'completed');
  });

  test('a project completed in another tab does not swallow edits here', async () => {
    a.sm.setProjectStatus(a.sm.getActiveProjectId(), 'completed');
    b.adapter.onStorageEvent(`${PREFIX}projects`);
    b.sm.setModuleState('i1', { text: 'from B' });
    assertDeepEqual(b.sm.getModuleState('i1'), { text: 'from B' });
    assertEqual(b.sm.getStorageStatus().conflict, 'changed');
  });

  test('import is refused until the conflict is settled', async () => {
    a.sm.setModuleState('i1', { text: 'from A' });
    await a.sm.flushNow();
    const err = await rejection(b.sm.importJSON(fileWith('file')));
    assertEqual(err?.code, 'otherTab');
    assertEqual(storedText(), 'from A');
  });

  test('an idle tab does not undo a setting made in the other one', () => {
    a.sm.set('settings.theme', 'dark');
    a.sm.save();
    b.sm.set('settings.language', 'en');
    b.sm.save();
    const stored = JSON.parse(localStorage.getItem(SETTINGS));
    assertEqual(stored.theme, 'dark');
    assertEqual(stored.language, 'en');
  });
});

/** Holds back calls of `target[name]` until the returned function is called. */
function holdBack(target, name) {
  const real = target[name].bind(target);
  let release;
  const released = new Promise((resolve) => { release = resolve; });
  target[name] = async (...args) => { await released; return real(...args); };
  return release;
}
const moment = () => new Promise((resolve) => { setTimeout(resolve, 5); });

suite('Changing the project while something else is running', () => {
  let db; let tab; let P; let Q;

  /** Name, instances and module states as stored. */
  const stored = (id) => {
    const item = (key) => JSON.parse(localStorage.getItem(`${PREFIX}p_${id}_${key}`));
    return [item('projectMeta').name, item('phases').define.map((i) => i.instanceId), Object.fromEntries(db.states.get(id))];
  };
  const fill = async (name) => {
    tab.sm.set('projectMeta.name', name);
    tab.sm.set('phases.define', [{ instanceId: `${name}1`, moduleId: 'sipoc' }]);
    tab.sm.setModuleState(`${name}1`, { text: name });
    tab.sm.save();
    await tab.sm.flushNow();
  };
  const untouchedQ = ['Q', ['Q1'], { Q1: { text: 'Q' } }];

  beforeEach(async () => {
    clear();
    db = memoryIdb();
    tab = await openTab(db);
    P = tab.sm.getActiveProjectId();
    await fill('P');
    Q = tab.sm.createProject('Q');
    await tab.sm.switchProject(Q);
    await fill('Q');
    await tab.sm.switchProject(P);
  });
  afterEach(clear);

  test('an import stays in the project it was started in', async () => {
    const release = holdBack(tab.adapter._idb, 'idbReplaceProjects');
    const imported = tab.sm.importJSON(fileWith('file'));
    const switched = tab.sm.switchProject(Q);
    await moment();
    release();
    await Promise.all([imported, switched]);
    tab.sm.save();
    await tab.sm.flushNow();
    assertDeepEqual(stored(P), ['Imported', ['i1'], { i1: { text: 'file' } }]);
    assertDeepEqual(stored(Q), untouchedQ);
    assertEqual(tab.sm.get('projectMeta.name'), 'Q');
  });

  test('an import started during a project change replaces neither project', async () => {
    const release = holdBack(tab.adapter._idb, 'idbGetAllForProject');
    const switched = tab.sm.switchProject(Q);
    const result = rejection(tab.sm.importJSON(fileWith('file')));
    await moment();
    release();
    await switched;
    assertEqual((await result)?.code, 'projectChanged');
    assertDeepEqual(stored(P), ['P', ['P1'], { P1: { text: 'P' } }]);
    assertDeepEqual(stored(Q), untouchedQ);
  });

  test('"keep this version" keeps the project it was asked for', async () => {
    const other = await openTab(db);
    await other.sm.switchProject(P);
    other.sm.setModuleState('P1', { text: 'other tab' });
    await other.sm.flushNow();
    tab.sm.setModuleState('P1', { text: 'this tab' });
    assertEqual(tab.sm.getStorageStatus().conflict, 'changed');
    const release = holdBack(tab.adapter, 'retry');
    const kept = tab.sm.keepThisVersion();
    const switched = tab.sm.switchProject(Q);
    await moment();
    release();
    await Promise.all([kept, switched]);
    assertDeepEqual(stored(P), ['P', ['P1'], { P1: { text: 'this tab' } }]);
    assertDeepEqual(stored(Q), untouchedQ);
  });

  test('saving while the next project loads writes the old one, not an empty one', async () => {
    const release = holdBack(tab.adapter._idb, 'idbGetAllForProject');
    const switched = tab.sm.switchProject(Q);
    await moment();
    tab.sm.set('projectMeta.name', 'P edited');
    tab.sm.setModuleState('P1', { text: 'edited' });
    tab.sm.save();
    release();
    await switched;
    assertDeepEqual(stored(Q), untouchedQ);
    assertDeepEqual(stored(P), ['P edited', ['P1'], { P1: { text: 'edited' } }]);
    assertEqual(tab.sm.get('phases.define').length, 1);
    assertEqual(asksOnClose(tab), false);
  });

  for (const [what, prepare] of /** @type {const} */ ([
    ['the old project is still being written', () => tab.sm.setModuleState('P1', { text: 'one' })],
    ['models of the next project are taken over', () => {
      localStorage.setItem(`${PREFIX}p_${Q}_models`, JSON.stringify({ m1: { id: 'm1', name: 'M', createdFromInstanceId: 'Q1' } }));
    }],
  ])) {
    test(`an edit belongs to the old project while ${what}`, async () => {
      const release = holdBack(tab.adapter._idb, 'idbBatch');
      prepare();
      let done = false;
      const switched = tab.sm.switchProject(Q).then(() => { done = true; });
      await moment();
      assertEqual(done, false);
      tab.sm.setModuleState('P1', { text: 'two' }); // the screen still shows P
      release();
      await switched;
      await tab.sm.flushNow();
      assertDeepEqual(db.states.get(P).get('P1'), { text: 'two' });
      assertEqual(db.states.get(Q).has('P1'), false);
    });
  }

  test('saving while the app starts writes nothing over the stored project', async () => {
    const adapter = new LocalAdapter(PREFIX, { ...db.api });
    const release = holdBack(adapter._idb, 'idbGetAllForProject');
    localStorage.setItem(SETTINGS, JSON.stringify({ theme: 'dark' }));
    const sm = new StateManager(new EventBus(), adapter);
    const loaded = sm.load();
    await moment();
    sm.save();
    release();
    await loaded;
    assertDeepEqual(stored(P), ['P', ['P1'], { P1: { text: 'P' } }]);
    assertEqual(JSON.parse(localStorage.getItem(SETTINGS)).theme, 'dark');
  });

  test('a deleted project cannot be opened any more', async () => {
    const release = holdBack(tab.adapter._idb, 'idbDeleteAllForProject');
    const deleted = tab.sm.deleteProject(Q);
    const switched = tab.sm.switchProject(Q);
    await moment();
    release();
    await Promise.all([deleted, switched]);
    assertEqual(tab.sm.getActiveProjectId(), P);
    assertEqual(tab.sm.get('projectMeta.name'), 'P');
  });

  test('an import into a project being deleted is refused', async () => {
    const release = holdBack(tab.adapter._idb, 'idbDeleteAllForProject');
    const deleted = tab.sm.deleteProject(P);
    const result = rejection(tab.sm.importJSON(fileWith('file')));
    const switched = tab.sm.switchProject(Q); // as the project menu does
    await moment();
    release();
    await Promise.all([deleted, switched]);
    assertEqual((await result)?.code, 'projectDeleted');
    assertEqual(localStorage.getItem(`${PREFIX}p_${P}_projectMeta`), null);
    assertEqual(db.states.has(P), false);
    assertDeepEqual(stored(Q), untouchedQ);
  });

  test('a write that never finishes does not block the project change', async () => {
    tab.sm._writeLimit = 20;
    const release = holdBack(tab.adapter._idb, 'idbBatch');
    tab.sm.setModuleState('P1', { text: 'edited' });
    const opened = tab.sm.switchProject(Q).then(() => true);
    assertTrue(await Promise.race([opened, new Promise((r) => { setTimeout(() => r(false), 500); })]), 'project change hangs');
    assertEqual(tab.sm.get('projectMeta.name'), 'Q');
    assertEqual(tab.sm.hasUnsavedEdits(), true);
    release();
    await tab.sm.flushNow();
    assertDeepEqual(db.states.get(P).get('P1'), { text: 'edited' });
    assertDeepEqual(stored(Q), untouchedQ);
  });

  test('a failed operation does not block the next one', async () => {
    db.fail = true;
    assertEqual((await rejection(tab.sm.importJSON(fileWith('file'))))?.code, 'notStored');
    db.fail = false;
    await tab.sm.switchProject(Q);
    assertEqual(tab.sm.getActiveProjectId(), Q);
  });

  test('an operation started by an event of another one runs after it', async () => {
    let switched;
    tab.bus.on('project:before-import', () => { switched = tab.sm.switchProject(Q); });
    await tab.sm.importJSON(fileWith('file'));
    await switched;
    assertDeepEqual(stored(P), ['Imported', ['i1'], { i1: { text: 'file' } }]);
    assertDeepEqual(stored(Q), untouchedQ);
  });

  test('a cancelled reload does not silence the question on closing', async () => {
    db.full = true;
    tab.sm.setModuleState('P1', { text: 'unsaved' });
    await tab.sm.flushNow();
    tab.sm.prepareReload();
    asksOnClose(tab); // the reload itself; the user stays
    assertEqual(asksOnClose(tab), true);
  });

  test('the last stored project cannot be deleted while a deleted one is still listed', async () => {
    const other = await openTab(db);
    await other.sm.switchProject(Q);
    await other.sm.deleteProject(P);
    tab.sm.setModuleState('P1', { text: 'unsaved' });
    assertEqual(tab.sm.getProjects().length, 2);
    assertEqual(await tab.sm.deleteProject(Q), false);
    assertEqual(JSON.parse(localStorage.getItem(`${PREFIX}projects`)).length, 1);
  });

  test('during a conflict the export holds both versions', async () => {
    const other = await openTab(db);
    await other.sm.switchProject(P);
    other.sm.setModuleState('P1', { text: 'other tab' });
    await other.sm.flushNow();
    const { projects } = JSON.parse(await tab.sm.exportAllJSON());
    assertDeepEqual(projects.map((p) => [p.projectMeta.name, Object.values(p.moduleStates)[0].text]),
      [['P', 'other tab'], ['P (2)', 'P'], ['Q', 'Q']]);
    assertEqual(tab.sm.hasSecondVersion(), true);
    assertEqual(other.sm.hasSecondVersion(), false);
  });
});

suite('IndexedDB stops answering', () => {
  let db; let tab; let first;
  const never = () => new Promise(() => {});
  /** Whether the promise settles although the storage hangs. */
  const ends = (promise) => Promise.race([
    Promise.resolve(promise).then(() => true),
    new Promise((resolve) => { setTimeout(() => resolve(false), 500); }),
  ]);

  beforeEach(async () => {
    clear();
    db = memoryIdb();
    tab = await openTab(db);
    tab.sm._writeLimit = 20;
    tab.adapter._limit = 20;
    first = tab.sm.getActiveProjectId();
    tab.sm.setModuleState('i1', { text: 'stored' });
    tab.sm.save();
    await tab.sm.flushNow();
  });
  afterEach(clear);

  test('a hanging write is reported, closing the page asks, until it is stored', async () => {
    const release = holdBack(tab.adapter._idb, 'idbBatch');
    tab.sm.setModuleState('i1', { text: 'edited' });
    assertEqual(tab.sm.getStorageStatus().unsaved, false);
    await new Promise((resolve) => { setTimeout(resolve, 40); });
    assertEqual(tab.sm.getStorageStatus().unsaved, true);
    assertEqual(tab.sm.hasUnsavedEdits(), true);
    release();
    await tab.sm.flushNow();
    assertEqual(tab.sm.getStorageStatus().unsaved, false);
    assertDeepEqual(db.states.get(first).get('i1'), { text: 'edited' });
  });

  test('exporting all projects goes on and holds the edit that is not stored', async () => {
    tab.adapter._idb.idbBatch = never;
    tab.sm.setModuleState('i1', { text: 'edited' });
    let json = null;
    assertTrue(await ends(tab.sm.exportAllJSON().then((text) => { json = text; })), 'export hangs');
    assertDeepEqual(JSON.parse(json).projects[0].moduleStates, { i1: { text: 'edited' } });
  });

  test('an import whose data is stored ends although an older write hangs', async () => {
    tab.adapter._idb.idbBatch = never;
    tab.sm.setModuleState('i1', { text: 'edited' });
    assertTrue(await ends(tab.sm.importJSON(fileWith('file'))), 'import hangs');
    assertDeepEqual(db.states.get(first).get('i1'), { text: 'file' });
  });

  test('deleting a project goes on', async () => {
    tab.sm.createProject('Second');
    tab.adapter._idb.idbDeleteAllForProject = never;
    assertTrue(await ends(tab.sm.deleteProject(first)), 'deletion hangs');
    assertDeepEqual(tab.sm.getProjects().map((p) => p.name), ['Second']);
  });

  test('a late deletion spares a project another tab kept in the meantime', async () => {
    const other = await openTab(db);
    tab.sm.createProject('Second');
    const release = holdBack(tab.adapter._idb, 'openDB');
    await tab.sm.deleteProject(first);
    await other.sm.keepThisVersion();
    release();
    await moment();
    assertDeepEqual(db.states.get(first)?.get('i1'), { text: 'stored' });
  });

  test('the app starts although the database does not open', async () => {
    const adapter = new LocalAdapter(PREFIX, { ...db.api, openDB: never });
    adapter._limit = 20;
    assertTrue(await ends(adapter.ready()), 'start hangs');
  });

  test('after a read without an answer, the next one gives up sooner, until one succeeds', async () => {
    const limits = [];
    const { idbGetAllForProject } = tab.adapter._idb;
    tab.adapter._idb.idbGetAllForProject = async (id, limit) => { limits.push(limit); return idbGetAllForProject(id); };
    db.fail = true;
    await tab.adapter.exportProjectDocs([first]);
    db.fail = false;
    await tab.adapter.exportProjectDocs([first, first]);
    assertDeepEqual(limits, [undefined, 3000, undefined]);
  });

  test('a project opened empty can be loaded once the storage answers again', async () => {
    db.fail = true;
    const late = await openTab(db);
    late.sm.setModuleState('i1', { text: '' }); // the workspace writes what opened empty
    await late.sm.retrySaving();
    assertEqual(late.sm.getStorageStatus().restorable, false);
    db.fail = false;
    await late.sm.retrySaving();
    assertEqual(late.sm.getStorageStatus().restorable, true);
    assertEqual(late.events.at(-1).restorable, true);
    assertDeepEqual(db.states.get(first).get('i1'), { text: 'stored' });
    late.sm.prepareReload();
    assertEqual(late.sm.hasUnsavedEdits(), false);
    assertDeepEqual((await openTab(db)).sm.getModuleState('i1'), { text: 'stored' });
  });
});
