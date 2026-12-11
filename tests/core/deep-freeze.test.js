/**
 * Tests for js/core/deep-freeze.js (test aid behind StateManager.guardModuleCache).
 */
import { suite, test, assertTrue, assertEqual, assertThrows } from '../test-utils.js';
import { deepFreeze } from '../../js/core/deep-freeze.js';

suite('deepFreeze', () => {
  test('freezes plain objects and arrays to the leaves and returns the same value', () => {
    const v = { a: [[1, 2], { b: [3] }], c: { d: null } };
    assertTrue(deepFreeze(v) === v);
    assertTrue(Object.isFrozen(v) && Object.isFrozen(v.a) && Object.isFrozen(v.a[0]) && Object.isFrozen(v.a[1].b) && Object.isFrozen(v.c));
    assertThrows(() => { v.a[0][0] = 9; });
  });

  test('leaves other objects and primitives as they are', () => {
    const when = new Date(0);
    const v = { when, n: 1 };
    deepFreeze(v);
    assertTrue(!Object.isFrozen(when), 'Date is not a container');
    assertEqual(deepFreeze(null), null);
    assertEqual(deepFreeze(3), 3);
  });
});
