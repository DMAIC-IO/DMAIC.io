import { suite, test, assertEqual, assertDeepEqual } from '../../test-utils.js';
import tables from '../../../js/modules/attribute-capability/domain/tables.js';
import { checkLinkable } from '../../helpers/row-names.js';
import { derivedReader } from '../../../js/core/derived.js';
import { model, sheet } from './fixture.js';

const t = (key) => key;
const build = (m, src) => {
  const d = tables.figures({ model: m, d: derivedReader(m, src, t), src, t, params: {} });
  return d && checkLinkable('attribute-capability', 'figures', d);
};

suite('attribute-capability: linkable table', () => {
  test('one row per figure with raw value and bounds', () => {
    const d = build(model(), sheet([3, 5], [100, 150]));
    assertDeepEqual(d.columns.map((c) => c.key), ['figure', 'value', 'lower', 'upper']);
    assertDeepEqual(d.rows.map((r) => r[0]), ['figRate_defectives', 'figPpm', 'figYield', 'figZ', 'figShifted']);
    assertEqual(d.rows[0][1], 0.032);
  });
  test('an unbounded Z has empty cells', () => {
    const z = build(model(), sheet([0], [100])).rows[3];
    assertDeepEqual([z[1], typeof z[2], z[3]], [null, 'number', null]);
  });
  test('no result, no table', () => {
    assertEqual(build(model({ countRef: null }), sheet([1], [10])), null);
  });
});
