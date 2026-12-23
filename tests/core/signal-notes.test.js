/**
 * core/signal-notes.js: annotations per choice of data columns, the rows
 * behind the points and the signal log. The commands are tested with the real
 * charts in modules/signal-notes-charts.test.js.
 */
import { suite, test, assertEqual, assertDeepEqual } from '../test-utils.js';
import { storedNotes, withNote, pointRows, signalNotesOf } from '../../js/core/signal-notes.js';

const ref = (columnId, sheetId = 's1') => ({ instanceId: 'ws1', sheetId, columnId });
const entry = (comment) => ({ comment, excluded: false, date: '', user: '' });
const T = (k) => `«${k}»`;

suite('signal-notes: stored sets', () => {
  test('one set per choice of columns; the order of the columns does not matter', () => {
    const m = { annotationSets: [] };
    Object.assign(m, withNote(m, [ref('a'), ref('b')], 2, entry('ab'), null));
    Object.assign(m, withNote(m, [ref('a')], 2, entry('a'), null));
    assertEqual(m.annotationSets.length, 2);
    assertEqual(storedNotes(m, [ref('b'), ref('a')])[2].comment, 'ab');
    assertEqual(storedNotes(m, [ref('a')])[2].comment, 'a');
    assertDeepEqual(storedNotes(m, [ref('a', 's2')]), {});
    assertDeepEqual(storedNotes(m, [ref('a'), ref('c')]), {});
  });

  test('withNote leaves the model alone and drops a set without annotations', () => {
    const m = { annotationSets: [{ refs: [ref('a')], annotations: { 1: entry('x') } }] };
    const next = withNote(m, [ref('a')], 1, null, null);
    assertDeepEqual(next.annotationSets, []);
    assertEqual(m.annotationSets[0].annotations[1].comment, 'x');
    assertDeepEqual(withNote({ annotationSets: [] }, [ref('a')], 1, null, null).annotationSets, []);
  });
});

suite('signal-notes: rows and log', () => {
  const read = (columns, ids) => ({ values: (r) => columns[r.columnId] ?? null, rowIds: () => ids });
  const both = (cells) => cells.every((v) => typeof v === 'number');

  test('pointRows keeps the rows that become points, up to the shorter column', () => {
    const cols = { a: [1, null, 3, 4], b: [1, 2, 3] };
    assertDeepEqual(pointRows(read(cols, ['r0', 'r1', 'r2', 'r3']), [ref('a'), ref('b')], both), ['r0', 'r2']);
  });

  test('pointRows is null without columns, row ids, a readable column or matching lengths', () => {
    assertEqual(pointRows(read({}, ['r0']), [], both), null);
    assertEqual(pointRows(read({ a: [1] }, null), [ref('a')], both), null);
    assertEqual(pointRows(read({ a: [1] }, ['r0']), [ref('a'), ref('gone')], both), null);
    assertEqual(pointRows(read({ a: [1] }, ['r0', 'r1']), [ref('a')], both), null);
  });

  test('two checks on one point are one line with both texts; one comment closes it', () => {
    const signals = { count: 5, signals: [{ index: 3, key: 'x' }, { index: 1, key: 'x' }, { index: 3, key: 'y' }] };
    const log = signalNotesOf(signals, { r3: entry('lot on hold') }, ['r0', 'r1', 'r2', 'r3', 'r4'], T);
    assertDeepEqual(log.map((e) => [e.index, e.signal, e.row, e.acknowledged]), [[1, '«x»', 'r1', false], [3, '«x», «y»', 'r3', true]]);
    assertDeepEqual(log[1].rules, []);
  });
});
