/**
 * Regression: the linkable tables (domain/tables.js) — fixed to one model,
 * independent of what the view shows.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../../test-utils.js';
import tables, { selections } from '../../../js/modules/regression/domain/tables.js';
import { State } from '../../../js/modules/regression/domain/model.js';
import { checkLinkable } from '../../helpers/row-names.js';
import { derivedReader } from '../../../js/core/derived.js';
import { sheetSource } from '../../helpers/sheet-source.js';

const ref = (c) => ({ instanceId: 'ws1', sheetId: 's1', columnId: c });
const keyOf = (c) => `ws1|s1|${c}`;
const X1 = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
const X2 = [2, 1, 4, 3, 6, 5, 8, 7, 10, 9];
const NOISE = [0.1, -0.2, 0.15, -0.05, 0.2, -0.1, 0.05, -0.15, 0.1, -0.1];
const SRC = sheetSource({ x1: X1, x2: X2, y: X1.map((x, i) => Math.exp(0.2 * x) * (3 + NOISE[i])) });
const t = (key) => key;

const make = (rest = {}) => State.fromJSON({ _schema: { version: '1.0' }, colRefs: [ref('x1'), ref('x2')], yRef: ref('y'), ...rest });
const build = (m, name, xKey = null) => {
  const d = tables[name]({ model: m, d: derivedReader(m, SRC, t), src: SRC, t, params: { xKey } });
  return d && checkLinkable('regression', name, d);
};

suite('regression linkable tables: scale in the title', () => {
  test('exp/log/power titles name the scale, polynomial titles stay plain', () => {
    const titles = (regType) => ['anova', 'coefficients'].map((name) => build(make({ regType, colRefs: [ref('x1')] }), name, regType === 'polynomial' ? null : keyOf('x1')).title);
    assertDeepEqual(titles('exponential'), ['anovaTable (ln y)', 'coefTable (ln y)']);
    assertDeepEqual(titles('logarithmic'), ['anovaTable (ln x)', 'coefTable (ln x)']);
    assertDeepEqual(titles('power'), ['anovaTable (ln y, ln x)', 'coefTable (ln y, ln x)']);
    assertDeepEqual(titles('polynomial'), ['anovaTable', 'coefTable']);
  });
});

suite('regression linkable tables', () => {
  test('polynomial: rows and a key per column', () => {
    for (const name of ['anova', 'coefficients']) {
      const d = build(make(), name);
      assertTrue(d.rows.length > 2, `${name} has rows`);
      assertTrue(d.columns.every((c) => c.key), `${name} has keys`);
    }
  });

  test('sorting the view by p does not reorder the linked coefficients', () => {
    assertDeepEqual(build(make({ coefSortByP: true }), 'coefficients'), build(make(), 'coefficients'));
  });

  test('single models: the fixed X counts, not the one shown', () => {
    const at = (shown, x) => build(make({ regType: 'exponential', activeXKey: keyOf(shown) }), 'coefficients', keyOf(x));
    assertDeepEqual(at('x2', 'x1'), at('x1', 'x1'));
    assertTrue(at('x1', 'x1').rows[0][1] !== at('x1', 'x2').rows[0][1], 'the models differ');
  });

  test('a removed X or another kind of model gives no result', () => {
    const single = make({ regType: 'exponential', colRefs: [ref('x2')] });
    for (const name of ['anova', 'coefficients']) {
      assertEqual(build(single, name, keyOf('x1')), null, `${name}: removed X`);
      assertEqual(build(single, name), null, `${name}: link to the polynomial`);
      assertEqual(build(make(), name, keyOf('x1')), null, `${name}: link to a single model`);
      assertEqual(build(new State(), name), null, `${name}: no data`);
    }
  });

  test('selections: the polynomial, or each single model by the name of its X', () => {
    const of = (m, name) => selections[name]({ model: m, d: derivedReader(m, SRC, t), src: SRC, t });
    for (const name of ['anova', 'coefficients']) {
      assertDeepEqual(of(make(), name), [{ params: { xKey: null } }]);
      const single = make({ regType: 'exponential' });
      const all = of(single, name);
      assertDeepEqual(all.map((s) => s.params.xKey), [keyOf('x1'), keyOf('x2')]);
      assertEqual(new Set(all.map((s) => s.suffix)).size, 2);
      for (const { params } of all) assertTrue(build(single, name, params.xKey) !== null);
    }
  });
});
