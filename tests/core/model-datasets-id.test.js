/**
 * Tests for the optional `id` on `datasets` rows — accepted as non-empty text,
 * kept on output, preserved by `rewriteColumnRefs`, part of the type text.
 */
import { suite, test, assertDeepEqual, assertThrows, assertTrue } from '../test-utils.js';
import { defineModel, datasets, columnRef, checkValue, describeType, rewriteColumnRefs } from '../../js/core/model.js';

const SLOTS = { x: columnRef({ required: true }), y: columnRef() };
const ds = datasets(SLOTS, { multi: true });
const ref = (c, i = 'ws-1') => ({ instanceId: i, columnId: c });

suite('datasets row id', () => {
  test('checkValue keeps a row id', () => {
    const out = checkValue(ds, 'datasets', [{ x: ref('c1'), y: ref('c2'), id: 'r1' }]);
    assertDeepEqual(out[0].id, 'r1');
    assertDeepEqual(out[0].x, ref('c1'));
  });
  test('a row without id stays without id', () => {
    assertTrue(!('id' in checkValue(ds, 'datasets', [{ x: ref('c1') }])[0]));
  });
  test('empty and non-text ids are rejected', () => {
    assertThrows(() => checkValue(ds, 'datasets', [{ x: ref('c1'), id: '' }]), /id/);
    assertThrows(() => checkValue(ds, 'datasets', [{ x: ref('c1'), id: 5 }]), /id/);
  });
  test('other unknown keys are still rejected', () => {
    assertThrows(() => checkValue(ds, 'datasets', [{ x: ref('c1'), foo: 1 }]), /foo/);
  });
  test('rewriteColumnRefs keeps the id', () => {
    const M = defineModel({ fields: { datasets: ds } });
    const out = rewriteColumnRefs(M, { datasets: [{ x: ref('c1', 'old'), y: null, id: 'r1' }] }, 'old', 'new');
    assertDeepEqual(out.datasets[0].id, 'r1');
    assertDeepEqual(out.datasets[0].x.instanceId, 'new');
  });
  test('the type text lists id as optional', () => {
    assertTrue(describeType(ds).includes('id?: string'));
  });
});
