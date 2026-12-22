/**
 * Tests for core/point-annotations.js
 */
import { suite, test, assertEqual, assertTrue, assertDeepEqual } from '../test-utils.js';
import {
  annotationEntry, mergeAnnotation, isAcknowledged, signalLogOf, userNameOf,
  rowOfPointIn, replaceAnnotation, requireRowKey,
} from '../../js/core/point-annotations.js';

suite('point-annotations', () => {
  test('mergeAnnotation creates a full entry from a patch', () => {
    assertDeepEqual(
      mergeAnnotation(undefined, { comment: 'Düse gereinigt', date: '2026-12-14', user: 'Anna' }),
      { comment: 'Düse gereinigt', excluded: false, date: '2026-12-14', user: 'Anna' });
  });
  test('mergeAnnotation keeps excluded when only the comment changes', () => {
    const r = mergeAnnotation({ comment: '', excluded: true, date: '', user: '' }, { comment: 'ok' });
    assertTrue(r.excluded);
    assertEqual(r.comment, 'ok');
  });
  test('mergeAnnotation returns null when all content is cleared', () => {
    assertEqual(mergeAnnotation({ comment: 'x', excluded: false, date: '', user: '' }, { comment: '' }), null);
  });
  test('mergeAnnotation keeps an entry with a date alone', () => {
    assertDeepEqual(mergeAnnotation(undefined, { date: '2026-12-14' }),
      { comment: '', excluded: false, date: '2026-12-14', user: '' });
  });
  test('mergeAnnotation ignores undefined patch values', () => {
    const prev = { comment: 'x', excluded: false, date: '', user: '' };
    assertDeepEqual(mergeAnnotation(prev, { comment: undefined, date: '2026-12-14' }),
      { comment: 'x', excluded: false, date: '2026-12-14', user: '' });
  });
  test('isAcknowledged needs a non-blank comment', () => {
    assertTrue(!(isAcknowledged({ comment: '  ' })));
    assertTrue(isAcknowledged({ comment: 'a' }));
    assertTrue(!(isAcknowledged(undefined)));
  });
  test('signalLogOf groups rules per point, joins annotations, drops out-of-range', () => {
    const ann = {
      3: { comment: 'a', excluded: false, date: '', user: '' },
      12: { comment: 'b', excluded: false, date: '', user: '' },
    };
    const log = signalLogOf([{ index: 3, ruleId: 2 }, { index: 3, ruleId: 1 }, { index: 9, ruleId: 1 }], ann, 10);
    assertEqual(log.length, 2);
    assertDeepEqual(log[0].rules, [1, 2]);
    assertEqual(log[0].index, 3);
    assertTrue(log[0].acknowledged);
    assertEqual(log[1].index, 9);
    assertTrue(!(log[1].acknowledged));
    assertEqual(log[1].comment, '');
    assertEqual(log[1].user, '');
  });
  test('userNameOf trims and defaults to empty', () => {
    assertEqual(userNameOf({ get: () => '  Anna ' }), 'Anna');
    assertEqual(userNameOf({ get: () => undefined }), '');
  });
  test('annotationEntry returns a schema', () => {
    assertTrue(!!annotationEntry());
  });
});

suite('point-annotations: worksheet rows', () => {
  const rows = ['a', 'b', 'c', 'd'];
  /** The rejected parameter of a call, `null` when it passes. */
  const rejected = (fn) => { try { fn(); return null; } catch (e) { return e.param ?? String(e); } };

  test('rowOfPointIn: the key shown at the point, else its first row, null without row ids', () => {
    assertEqual(rowOfPointIn({ d: { comment: 'x' } }, rows, 1, 2), 'd');
    assertEqual(rowOfPointIn({}, rows, 1, 2), 'c');
    assertEqual(rowOfPointIn({}, rows, 1), 'b');
    assertEqual(rowOfPointIn({}, null, 1), null);
    assertEqual(rowOfPointIn({}, rows, 9), null);
  });

  test('replaceAnnotation: stores under the row, replaces the position entry, leaves the input alone', () => {
    const stored = { 1: { comment: 'old' }, 3: { comment: 'other' } };
    assertDeepEqual(replaceAnnotation(stored, 1, { comment: 'new' }, 'b'), { 3: { comment: 'other' }, b: { comment: 'new' } });
    assertDeepEqual(replaceAnnotation(stored, 1, { comment: 'new' }, null), { 1: { comment: 'new' }, 3: { comment: 'other' } });
    assertDeepEqual(replaceAnnotation({ b: { comment: 'x' } }, 1, null, 'b'), {});
    assertDeepEqual(Object.keys(stored), ['1', '3']);
  });

  test('requireRowKey: resolves the row; a named row must be that row and no digits', () => {
    assertEqual(requireRowKey({}, rows, 1, undefined), 'b');
    assertEqual(requireRowKey({}, rows, 1, 'b'), 'b');
    assertEqual(requireRowKey({}, null, 1, undefined), null);
    assertEqual(requireRowKey({}, null, 1, 'b'), 'b');
    assertEqual(rejected(() => requireRowKey({}, rows, 1, 'c')), 'row');
    assertEqual(rejected(() => requireRowKey({}, null, 1, '1')), 'row');
    assertEqual(rejected(() => requireRowKey({ a: { comment: 'x' } }, null, 1, undefined)), 'row');
  });
});
