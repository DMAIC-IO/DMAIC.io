/**
 * Tests for js/core/plain-state.js. The measure is what the storage did before:
 * `structuredClone` for the copy, equal JSON texts for the comparison.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../test-utils.js';
import { cloneState, sameState } from '../../js/core/plain-state.js';

/** The comparison as it was: equal text; a state JSON cannot express always counts as changed. */
function sameText(a, b) {
  try { return JSON.stringify(a) === JSON.stringify(b); } catch { return false; }
}

const cycle = () => { const o = { a: 1 }; o.self = o; return o; };

/** Like Alpine's reactive objects: nested containers come out as proxies, too. */
const reactive = (v) => (v === null || typeof v !== 'object' ? v
  : new Proxy(v, { get: (t, k, r) => reactive(Reflect.get(t, k, r)) }));

const errorOf = (fn) => { try { fn(); return null; } catch (e) { return `${e.name}: ${e.message}`; } };

suite('plain-state — sameState answers like the JSON text', () => {
  const hole = [1, , 3]; // eslint-disable-line no-sparse-arrays
  const cases = {
    'NaN and NaN': [{ v: NaN }, { v: NaN }, true],
    'NaN and null': [{ v: NaN }, { v: null }, true],
    'Infinity and null': [[Infinity], [null], true],
    '-0 and 0': [{ v: -0 }, { v: 0 }, true],
    'undefined in a list and null': [[1, undefined], [1, null], true],
    'a hole in a list and null': [hole, [1, null, 3], true],
    'undefined and an absent key': [{ a: 1, b: undefined }, { a: 1 }, true],
    'undefined and null at a key': [{ a: undefined }, { a: null }, false],
    'another key order': [{ a: 1, b: 2 }, { b: 2, a: 1 }, false],
    'two equal dates': [{ d: new Date(5) }, { d: new Date(5) }, true],
    'two dates': [{ d: new Date(5) }, { d: new Date(6) }, false],
    'a date and its text': [{ d: new Date(5) }, { d: new Date(5).toISOString() }, true],
    'an invalid date and null': [{ d: new Date(NaN) }, { d: null }, true],
    'number and text': [[1], ['1'], false],
    'list and object': [{ v: [] }, { v: {} }, false],
    'empty and absent list': [{ v: [] }, {}, false],
    'null and object': [{ v: null }, { v: {} }, false],
    'another length': [[1, 2], [1, 2, 3], false],
    'one cell far down': [[...Array(5000).fill(1), 2], [...Array(5000).fill(1), 3], false],
    'a map': [{ m: new Map([[1, 2]]) }, { m: new Map() }, true],
    'a cycle': [cycle(), cycle(), false],
    'a bigint': [{ v: 1n }, { v: 1n }, false],
    'a bigint in a list': [[1n], [1n], false],
  };
  for (const [name, [a, b, expected]] of Object.entries(cases)) {
    test(name, () => {
      assertEqual(sameText(a, b), expected, 'the answer so far');
      assertEqual(sameState(a, b), expected);
      assertEqual(sameState(b, a), expected);
    });
  }

  test('every pair out of many small values', () => {
    const leaves = [null, undefined, NaN, Infinity, 0, -0, 1, '', '0', 'null', true, false, new Date(0), [], {}, [null], [undefined], { a: undefined }];
    const values = [...leaves, ...leaves.map((v) => [v]), ...leaves.map((v) => ({ a: v })), ...leaves.map((v) => ({ a: 1, b: [v, 2] }))];
    for (const a of values) for (const b of values) {
      const [x, y] = [{ v: a }, { v: b }];
      if (sameState(x, y) !== sameText(x, y)) throw new Error(`${JSON.stringify(x)} / ${JSON.stringify(y)}: ${sameState(x, y)}`);
    }
  });
});

suite('plain-state — cloneState copies like structuredClone', () => {
  test('values, holes and undefined keys stay as they are', () => {
    const state = { a: [1, , 3], u: undefined, n: NaN, z: -0, t: { x: [{ y: 'ä' }] }, e: [] }; // eslint-disable-line no-sparse-arrays
    const [out, reference] = [cloneState(state), structuredClone(state)];
    assertDeepEqual(out, reference);
    assertEqual('u' in out, true);
    assertEqual(1 in out.a, false);
    assertTrue(Number.isNaN(out.n) && Object.is(out.z, -0));
  });

  test('an object far down in a column is copied, not shared', () => {
    const column = [...Array(5000).fill('x'), { deep: [1] }];
    const out = cloneState({ columns: [column] });
    column[5000].deep[0] = 99;
    column[0] = 'changed';
    assertDeepEqual(out.columns[0][5000], { deep: [1] });
    assertEqual(out.columns[0][0], 'x');
  });

  test('a reactive proxy far down in a column is unwrapped and copied', () => {
    const live = { deep: [1] };
    const out = cloneState(reactive({ columns: [[...Array(5000).fill('x'), live]] }));
    live.deep[0] = 99;
    assertDeepEqual(out.columns[0][5000], { deep: [1] });
    structuredClone(out); // throws on a proxy
  });

  test('dates, maps and class instances come out as from structuredClone', () => {
    class Point { constructor() { this.x = 1; } }
    const out = cloneState({ d: new Date(5), m: new Map([[1, [2]]]), p: new Point() });
    assertTrue(out.d instanceof Date && out.d.getTime() === 5);
    assertDeepEqual(out.m.get(1), [2]);
    assertEqual(Object.getPrototypeOf(out.p), Object.prototype);
  });

  test('a cycle is kept', () => {
    const out = cloneState(cycle());
    assertTrue(out.self === out);
  });

  test('a function and a symbol fail with the same error', () => {
    for (const bad of [{ f() {} }, { l: [1, () => 1] }, { s: Symbol('x') }]) {
      const expected = errorOf(() => structuredClone(bad));
      assertTrue(expected !== null);
      assertEqual(errorOf(() => cloneState(bad)), expected);
    }
  });
});
