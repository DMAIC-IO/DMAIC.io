/**
 * Tests for `fill: true` on a key of an `object` (core/model.js): a missing key
 * is filled with its default on writing, so calls without a key added later
 * stay valid and the model never holds `undefined`.
 */
import { suite, test, assert, assertEqual, assertDeepEqual, assertThrows } from '../test-utils.js';
import {
  defineModel, command, object, list, number, text, oneOf, setFields, describeType,
} from '../../js/core/model.js';
import { schemaApiEntry } from '../../js/core/api/api-schema.js';

const plain = (v) => JSON.parse(JSON.stringify(v));
const PARAMS = {
  name: text(),
  level: number({ min: 0, fill: true, default: (c) => c.confidenceLevel }),
  method: oneOf(['normal', 'boxcox'], { fill: true }),
  group: object({ a: number({ nullable: true }), b: number({ default: 3 }) }, { fill: true }),
};
const State = defineModel({
  fields: { params: object(PARAMS, { keysOf: 'Params' }), rows: list(object({ id: text(), weight: number({ fill: true, default: 1 }) })) },
  commands: { put: command({ params: { row: object({ id: text(), weight: number({ fill: true, default: 1 }) }) }, run({ row }) { this.rows.push(row); } }) },
});
const CTX = { cycle: 'dmaic', confidenceLevel: 90, power: 80 };
const FULL = { name: 'x', level: 90, method: 'normal', group: { a: null, b: 3 } };

suite('core/model: fill', () => {
  test('a new model holds every key', () => {
    assertDeepEqual(plain(new State(CTX).params), { ...FULL, name: '' });
  });
  test('a missing key gets its default on every way of writing, also from the context', () => {
    const set = new State(CTX);
    assertDeepEqual(plain(setFields(set, { params: { name: 'x' } })), { params: FULL });
    assertDeepEqual(plain(set.params), FULL);
    const assigned = new State(CTX);
    assigned.params = { name: 'x' };
    assertDeepEqual(plain(assigned.params), FULL);
    set.rows = [{ id: 'a' }];
    set.put({ row: { id: 'b' } });
    assertDeepEqual(plain(set.rows), [{ id: 'a', weight: 1 }, { id: 'b', weight: 1 }]);
    for (const repair of [false, true]) {
      assertDeepEqual(plain(State.fromJSON({ params: { name: 'x' } }, { repair, context: CTX }).params), FULL);
    }
  });
  test('each filled object is its own', () => {
    const [a, b] = [new State(CTX), new State(CTX)];
    for (const m of [a, b]) m.params = { name: 'x' };
    a.params.group.b = 9;
    assertEqual(b.params.group.b, 3);
  });
  test('a given value is checked, the passed object stays untouched, other keys stay required', () => {
    const given = { name: 'x', level: 5 };
    const m = new State(CTX);
    m.params = given;
    assertEqual(m.params.level, 5);
    assertDeepEqual(given, { name: 'x', level: 5 });
    assertThrows(() => { m.params = { name: 'x', level: -1 }; }, /level/);
    assertThrows(() => { m.params = { name: 'x', group: { a: 1 } }; }, /missing key "b" of params\.group/);
    assertThrows(() => { m.params = { level: 5 }; }, /missing key "name" of params; expected: name, \[level\], \[method\], \[group\]/);
  });
  test('the type names the key as present, describe lets a client leave it out', () => {
    assertEqual(describeType(object({ a: number({ fill: true }) })), '{ a: number }');
    const { keys } = schemaApiEntry(State).fields.params;
    assertDeepEqual(Object.keys(keys).filter((k) => keys[k].optional === true), ['level', 'method', 'group']);
  });
  test('only on a key of an object, never together with optional', () => {
    assertThrows(() => object({ a: number({ fill: true, optional: true }) }), /fill/);
    assertThrows(() => defineModel({ fields: { a: number({ fill: true }) } }), /fill/);
    assertThrows(() => command({ params: { a: number({ fill: true }) }, run() {} }), /fill/);
    assert(object({ a: number({ fill: true }) }).shape.a.fill === true);
  });
});
