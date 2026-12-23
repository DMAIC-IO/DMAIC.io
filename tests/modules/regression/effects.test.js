/**
 * Regression: effects per error (domain/effects.js) — t limits against the
 * split-plot reference, Lenth's limit against values recomputed with SciPy,
 * and the reasons without a limit.
 */
import { suite, test, assertEqual, assertDeepEqual, assertClose, assertTrue } from '../../test-utils.js';
import { State } from '../../../js/modules/regression/domain/model.js';
import { analyze } from '../../../js/modules/regression/domain/analyze.js';
import { effectsOf, hasLenthLimit } from '../../../js/modules/regression/domain/effects.js';
import { tInv } from '../../../js/engines/math-utils.js';
import { evaluateDerived } from '../../../js/core/derived.js';
import { sheetSource } from '../../helpers/sheet-source.js';
import { twoCubed, excludedExcept, EFFECTS } from '../../helpers/two-cubed.js';

const fixtures = await (await fetch(new URL('../../fixtures/doe/split-plot.fixtures.json', import.meta.url))).json();
const ref = (/** @type {string} */ c) => ({ instanceId: 'ws1', sheetId: 's1', columnId: c });
const make = (rest = {}) => State.fromJSON({
  _schema: { version: '1.0' }, colRefs: ['A', 'B', 'C'].map(ref), yRef: ref('y'), polyDegree: 3, excludedTerms: excludedExcept(), ...rest,
});
const effects = (rest = {}, sheet = twoCubed(), alpha = 0.05, types = {}) => /** @type {any} */ (
  effectsOf(analyze(/** @type {any} */ (make(rest)), sheetSource(sheet, { types })).poly, alpha));
const names = (/** @type {any} */ g) => g.effects.map((/** @type {any} */ e) => e.term);
const standing = (/** @type {any} */ g) => g.effects.filter((/** @type {any} */ e) => e.significant).map((/** @type {any} */ e) => e.term);

suite('regression: effects of a saturated design', () => {
  test('2^3: effects in units of y, limit after Lenth', () => {
    const e = effects();
    assertDeepEqual([e.reason, e.missing, e.omitted, e.groups.length], [null, [], [], 1]);
    const g = e.groups[0];
    assertDeepEqual([g.error, g.method, g.reason], ['residual', 'lenth', null]);
    assertDeepEqual(names(g), ['A', 'B', 'A·B', 'C', 'B·C', 'A·C', 'A·B·C']);
    for (const x of g.effects) assertClose(x.value, EFFECTS[/** @type {keyof typeof EFFECTS} */ (x.term)], 1e-9, x.term);
    assertClose(g.pse, 0.975, 1e-9);
    assertClose(g.limit, 3.67002, 1e-5);
    assertDeepEqual(standing(g), ['A', 'B', 'A·B']);
    assertEqual(hasLenthLimit(e), true);
  });

  test('original units give the same effects', () => {
    const g = effects({}, twoCubed([[180, 220], [10, 20], [3, 5]])).groups[0];
    for (const x of g.effects) assertClose(x.value, EFFECTS[/** @type {keyof typeof EFFECTS} */ (x.term)], 1e-8, x.term);
  });

  test('split-plot: one limit per error, none for a single effect', () => {
    const sheet = { ...twoCubed(), wp: twoCubed().A };
    const [wp, sp] = effects({ wholePlotRef: ref('wp') }, sheet).groups;
    assertDeepEqual([wp.error, wp.method, wp.reason, wp.limit, names(wp)], ['wholePlot', 'lenth', 'tooFewEffects', null, ['A']]);
    assertEqual(wp.effects[0].significant, null);
    assertClose(wp.effects[0].value, 10, 1e-9);
    assertDeepEqual([sp.error, sp.method, sp.reason, sp.effects.length], ['subplot', 'lenth', null, 6]);
    assertClose(sp.limit, 4.19509, 1e-5);
    assertDeepEqual(standing(sp), ['B']);
  });

  test('three levels: Lenth does not hold', () => {
    const e = effects({ colRefs: [ref('A')], polyDegree: 2, excludedTerms: [] }, { A: [1, 2, 3], y: [1, 4, 2] });
    assertDeepEqual([e.groups[0].reason, e.groups[0].limit, e.groups[0].effects], ['lenthDesign', null, []]);
    assertEqual(hasLenthLimit(e), false);
  });

  test('a missing response: the columns are not orthogonal any more', () => {
    const sheet = twoCubed();
    sheet.y[7] = null;
    const e = effects({ excludedTerms: [...excludedExcept(), 'A·B·C'] }, sheet);
    assertEqual(e.groups[0].reason, 'lenthDesign');
  });
});

suite('regression: effects with error degrees of freedom', () => {
  test('split-plot: squares of the values are the F values of the reference', () => {
    const c = fixtures.test_cases.find((/** @type {any} */ x) => x.id === 'full-2x2x2-one-hard');
    const LEVELS = [[180, 220], [10, 20], [3, 5]];
    const sheet = {
      ...Object.fromEntries(['A', 'B', 'C'].map((id, j) => [id, c.inputs.X.map((/** @type {number[]} */ row) => LEVELS[j][row[j + 1] < 0 ? 0 : 1])])),
      y: [...c.inputs.y], wp: [...c.inputs.wholePlots],
    };
    const e = effects({ polyDegree: 2, excludedTerms: ['A²', 'B²', 'C²'], wholePlotRef: ref('wp') }, sheet);
    const all = e.groups.flatMap((/** @type {any} */ g) => g.effects);
    for (const x of c.expected.terms) {
      const own = all.find((/** @type {any} */ y) => y.term.replace('·', '') === x.id);
      assertClose(own.value ** 2, x.f, Math.max(1e-8, x.f * 1e-6), x.id);
      assertEqual(own.significant, x.p < 0.05, x.id);
    }
    assertDeepEqual(e.groups.map((/** @type {any} */ g) => [g.error, g.method, g.df]), [['wholePlot', 't', 4], ['subplot', 't', 13]]);
    assertClose(e.groups[0].limit, tInv(0.975, 4), 1e-9);
    assertClose(e.groups[1].limit, tInv(0.975, 13), 1e-9);
  });

  test('one degree of freedom: t limit 12.7', () => {
    const g = effects({ excludedTerms: [...excludedExcept(), 'A·B·C'] }).groups[0];
    assertDeepEqual([g.method, g.df, g.pse], ['t', 1, null]);
    assertClose(g.limit, 12.7062, 1e-3);
    assertDeepEqual(names(g).slice(0, 3), ['A', 'B', 'A·B']);
  });

  test('alpha changes the limit, not the values', () => {
    const [a, b] = [effects().groups[0], effects({}, twoCubed(), 0.2).groups[0]];
    assertTrue(b.limit < a.limit);
    assertDeepEqual(b.effects.map((/** @type {any} */ x) => x.value), a.effects.map((/** @type {any} */ x) => x.value));
  });

  test('a missing lower-order term: a reason, no effects', () => {
    const e = effects({ polyDegree: 2, excludedTerms: ['A²', 'B²', 'C²', 'B', 'A·C', 'B·C'] });
    assertDeepEqual([e.reason, e.missing, e.groups], ['hierarchy', ['B'], []]);
  });

  test('data without noise: no limit and no infinite values', () => {
    const base = twoCubed();
    const e = effects({ polyDegree: 1, excludedTerms: [] }, { ...base, y: base.A.map((a) => 3 + 2 * a) });
    assertDeepEqual([e.groups[0].reason, e.groups[0].effects], ['noNoise', []]);
  });

  test('categorical: two levels are an effect, three are left out by name', () => {
    const base = twoCubed();
    const two = effects({ polyDegree: 1, excludedTerms: [] }, { ...base, A: base.A.map((a) => (a < 0 ? 'lo' : 'hi')) }, 0.05, { A: 'text' });
    assertTrue(names(two.groups[0]).includes('A'));
    const three = effects({ polyDegree: 1, excludedTerms: [] }, { ...base, A: ['a', 'b', 'c', 'a', 'b', 'c', 'a', 'b'] }, 0.05, { A: 'text' });
    assertDeepEqual(three.omitted, ['A']);
    assertDeepEqual(names(three.groups[0]).sort(), ['B', 'C']);
  });

  test('no polynomial or no term: nothing', () => {
    assertEqual(effectsOf(null, 0.05), null);
    assertEqual(effects({ polyDegree: 1, excludedTerms: ['A', 'B', 'C'] }), null);
  });

  test('read(): the derived effects follow alpha of the model', () => {
    const d = evaluateDerived(make({ alpha: 0.05 }), sheetSource(twoCubed()), ['effects'], (/** @type {string} */ k) => k).effects;
    assertClose(d.groups[0].limit, 3.67002, 1e-5);
  });
});
