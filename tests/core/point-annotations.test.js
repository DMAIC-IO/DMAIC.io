/**
 * Tests for core/point-annotations.js
 */
import { suite, test, assertEqual, assertTrue, assertDeepEqual } from '../test-utils.js';
import {
  annotationEntry, mergeAnnotation, isAcknowledged, signalLogOf, todayIso, userNameOf,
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
  test('todayIso formats the local date', () => {
    assertEqual(todayIso(new Date(2026, 0, 5)), '2026-01-05');
  });
  test('userNameOf trims and defaults to empty', () => {
    assertEqual(userNameOf({ get: () => '  Anna ' }), 'Anna');
    assertEqual(userNameOf({ get: () => undefined }), '');
  });
  test('annotationEntry returns a schema', () => {
    assertTrue(!!annotationEntry());
  });
});
