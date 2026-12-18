/**
 * Write guard of a model (core/write-guard.js, core/model.js): in a closed
 * project content is read-only, view fields stay writable.
 */
import { suite, test, assertEqual, assertDeepEqual, assertThrows } from '../test-utils.js';
import {
  defineModel, command, text, number, boolean, list, object, table, setFields, markTableChanged,
  runCommand, setCommandObserver, setHistoryMode, recordInverse, checkInvariantsAfter,
} from '../../js/core/model.js';
import { setWriteGuard, isReadOnlyError, requireWritable } from '../../js/core/write-guard.js';

const REASON = 'closed';

const Doc = defineModel({
  fields: { title: text(), items: list(object({ id: text(), done: boolean() })) },
  view: { open: boolean(), zoom: number({ default: 1 }) },
  commands: {
    rename: command({ params: { title: text() }, run({ title }) { this.title = title; } }),
    finish: command({ params: {}, returns: number(), run() { this.items.forEach((i) => { i.done = true; }); return this.items.length; } }),
    toggle: command({ params: {}, returns: boolean(), run() { this.open = !this.open; return this.open; } }),
    openAndRename: command({ params: {}, run() { this.open = true; this.rename({ title: 'x' }); } }),
  },
});

/** @param {boolean} [closed] */
function doc(closed = true) {
  const m = Doc.fromJSON({ title: 'a', items: [{ id: '1', done: false }] });
  const state = { closed };
  setWriteGuard(m, () => (state.closed ? REASON : null));
  return { m, state };
}

suite('write guard — model', () => {
  test('a command that changes content throws and leaves the model as it was', () => {
    const { m } = doc();
    const before = m.toJSON();
    for (const run of [() => m.rename({ title: 'b' }), () => m.finish(), () => m.openAndRename(), () => m.execute({ type: 'finish' })]) {
      assertThrows(run, /^closed$/);
      assertDeepEqual(m.toJSON(), before);
    }
  });

  test('the error is recognizable for API clients and for the surface', () => {
    const { m } = doc();
    try { m.finish(); } catch (err) {
      assertEqual(isReadOnlyError(err), true);
      assertEqual(err.code, 'project_completed');
      assertEqual(err.commonKey, 'app.projectReadOnly');
      return;
    }
    throw new Error('finish did not throw');
  });

  test('a command that only changes view fields runs, returns and reports', () => {
    const { m } = doc();
    const seen = [];
    setCommandObserver(m, (name, args, result) => { seen.push([name, args, result]); });
    assertEqual(m.toggle(), true);
    assertEqual(m.open, true);
    assertDeepEqual(seen, [['toggle', {}, true]]);
  });

  test('a refused command reports nothing', () => {
    const { m } = doc();
    const seen = [];
    setCommandObserver(m, (name) => { seen.push(name); });
    assertThrows(() => m.openAndRename(), /^closed$/);
    assertDeepEqual(seen, []);
  });

  test('a command that leaves the content as it is runs', () => {
    const { m } = doc();
    m.rename({ title: 'a' });
    assertEqual(m.title, 'a');
  });

  test('fields: content is refused, view fields and equal values are not', () => {
    const { m } = doc();
    assertThrows(() => { m.title = 'b'; }, /^closed$/);
    assertThrows(() => setFields(m, { title: 'b' }), /^closed$/);
    assertThrows(() => checkInvariantsAfter(m, 'items', () => { m.items[0].done = true; }), /^closed$/);
    m.title = 'a';
    m.zoom = 2;
    assertDeepEqual([m.title, m.items[0].done, m.zoom], ['a', false, 2]);
  });

  test('a viewmodel command cannot write through the model', () => {
    const { m } = doc();
    const vm = { model: m };
    const def = command({ params: {}, run() { this.model.rename({ title: 'b' }); } });
    assertThrows(() => runCommand('vmRename', def, vm, m, {}), /^closed$/);
    assertEqual(m.title, 'a');
  });

  test('everything works again after reopening', () => {
    const { m, state } = doc();
    assertThrows(() => requireWritable(m), /^closed$/);
    state.closed = false;
    requireWritable(m);
    m.rename({ title: 'b' });
    assertEqual(m.title, 'b');
  });

  test('tables and inverse history: a cell change is refused, a view change records no step', () => {
    const Sheet = defineModel({
      fields: { data: table() },
      view: { col: number() },
      commands: {
        setCell: command({
          params: { v: number() },
          run({ v }) { recordInverse(this, { type: 'setCell', v: 0 }); this.data.columns[0][0] = v; markTableChanged(this, this.data); },
        }),
        select: command({ params: { col: number() }, run({ col }) { this.col = col; } }),
      },
    });
    const m = Sheet.fromJSON({ data: { rowCount: 1, columns: [[5]] } });
    setHistoryMode(m, 'inverse');
    setWriteGuard(m, () => REASON);
    const steps = [];
    setCommandObserver(m, (_n, _a, _r, inverses) => { if (inverses?.length) steps.push(inverses); });
    assertThrows(() => m.setCell({ v: 9 }), /^closed$/);
    assertEqual(m.data.get(0, 0), 5);
    m.select({ col: 3 });
    assertEqual(m.col, 3);
    assertDeepEqual(steps, []);
  });
});
