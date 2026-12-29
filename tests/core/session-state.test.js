/**
 * Session store (core/session-state.js): what a view leaves behind for its
 * return, per project and instance, in memory only.
 */
import { suite, test, assertEqual, assertTrue } from '../test-utils.js';
import { createSessionStore } from '../../js/core/session-state.js';

suite('session store', () => {
  test('entries of two projects with the same instance id are separate', () => {
    const store = createSessionStore();
    store.of('p1', 'i1').set('filter', 'a');
    store.of('p2', 'i1').set('filter', 'b');
    assertEqual(store.of('p1', 'i1').get('filter'), 'a');
    assertEqual(store.of('p2', 'i1').get('filter'), 'b');
  });

  test('an unknown key reads undefined', () => {
    assertEqual(createSessionStore().of('p1', 'i1').get('filter'), undefined);
  });

  test('values are kept by reference', () => {
    const store = createSessionStore();
    const buffer = new Uint8Array(4);
    store.of('p1', 'i1').set('file', buffer);
    assertTrue(store.of('p1', 'i1').get('file') === buffer);
  });

  test('drop clears one instance, also for an entry handed out before', () => {
    const store = createSessionStore();
    const held = store.of('p1', 'i1');
    held.set('filter', 'a');
    store.of('p1', 'i2').set('filter', 'b');
    store.drop('p1', 'i1');
    assertEqual(held.get('filter'), undefined);
    assertEqual(store.of('p1', 'i1').get('filter'), undefined);
    assertEqual(store.of('p1', 'i2').get('filter'), 'b');
  });

  test('an entry handed out before a drop no longer reaches the store', () => {
    const store = createSessionStore();
    const held = store.of('p1', 'i1');
    store.drop('p1', 'i1');
    held.set('filter', 'late');
    assertEqual(store.of('p1', 'i1').get('filter'), undefined);
  });

  test('dropProject clears all instances of one project', () => {
    const store = createSessionStore();
    store.of('p1', 'i1').set('filter', 'a');
    store.of('p1', 'i2').set('filter', 'b');
    store.of('p2', 'i1').set('filter', 'c');
    store.dropProject('p1');
    assertEqual(store.of('p1', 'i1').get('filter'), undefined);
    assertEqual(store.of('p1', 'i2').get('filter'), undefined);
    assertEqual(store.of('p2', 'i1').get('filter'), 'c');
  });

  test('clear empties the entry and leaves it usable', () => {
    const entry = createSessionStore().of('p1', 'i1');
    entry.set('filter', 'a');
    entry.clear();
    assertEqual(entry.get('filter'), undefined);
    entry.set('filter', 'b');
    assertEqual(entry.get('filter'), 'b');
  });
});
