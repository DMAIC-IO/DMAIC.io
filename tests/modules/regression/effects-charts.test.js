/**
 * Regression: Pareto and normal plot of the effects and the texts beside them.
 */
import { suite, test, assertEqual, assertDeepEqual, assertClose, assertTrue } from '../../test-utils.js';
import { effectsParetoConfig, effectsNormalConfig } from '../../../js/modules/regression/viewmodel/charts.js';
import { effectsLines, effectGroupLines, tabsOf } from '../../../js/modules/regression/viewmodel/present.js';
import { checkValue } from '../../../js/core/model.js';
import barChart from '../../../js/widgets/bar-chart/schema.js';
import scatterChart from '../../../js/widgets/scatter-chart/schema.js';
import { normalOrderStatistics } from '../../../js/engines/regression-engine.js';

const t = (/** @type {string} */ k, /** @type {any} */ p) => (p ? `${k}:${JSON.stringify(p)}` : k);
const R = { _nameY: 'Y' };
/** @returns {any} */
const group = (over = {}) => ({
  error: 'residual', method: 'lenth', reason: null, df: 4 / 3, limit: 3, pse: 0.5,
  effects: [
    { term: 'A', value: -8, significant: true }, { term: 'B', value: 2, significant: false },
    { term: 'A·B', value: 1, significant: false }, { term: 'C', value: -0.5, significant: false },
  ],
  ...over,
});
const NO_LIMIT = { reason: 'tooFewEffects', df: null, limit: null, pse: null, effects: [{ term: 'A', value: 10, significant: null }] };

suite('regression: Pareto of the effects', () => {
  test('sizes in descending order with the limit as a line', () => {
    const c = /** @type {any} */ (effectsParetoConfig(group(), R, t, 'de'));
    assertDeepEqual(c.categories, ['A', 'B', 'A·B', 'C']);
    assertDeepEqual(c.groups[0].values, [8, 2, 1, 0.5]);
    assertDeepEqual(c.groups[0].colors, ['var(--color-chart-1)', ...Array(3).fill('var(--color-text-tertiary)')]);
    assertEqual(c.numericCategories, false);
    assertEqual(c.moduleRefLines.length, 1);
    const { key, dir, value } = c.moduleRefLines[0];
    assertDeepEqual([key, dir, value], ['l:limit', 'h', 3]);
    assertEqual(c.yLabel, 'effectsSizeLabel:{"y":"Y"}');
  });

  test('t values name their axis |t|', () => {
    assertEqual(/** @type {any} */ (effectsParetoConfig(group({ method: 't', pse: null }), R, t, 'de')).yLabel, '|t|');
  });

  test('p-values: the axis names the scale, the line carries α and not its height', () => {
    const p = (/** @type {number} */ alpha) => group({ error: 'mixed', method: 'p', df: null, pse: null, limit: -Math.log10(alpha), effects: [{ term: 'A', value: 3, significant: true }, { term: 'B', value: 1, significant: false }, { term: 'C', value: 0, significant: false }] });
    const c = /** @type {any} */ (effectsParetoConfig(p(0.05), R, t, 'de'));
    assertDeepEqual([c.title, c.yLabel, c.groups[0].name], ['effectsParetoP', 'effectsPLabel', 'effectsPLabel']);
    assertDeepEqual([c.moduleRefLines[0].label, c.moduleRefLines[0].showLabel], ['α = 0,05', true]);
    assertEqual(/** @type {any} */ (effectsParetoConfig(p(0.001), R, t, 'en')).moduleRefLines[0].label, 'α = 0.001');
    assertDeepEqual(checkValue(barChart.props.config, 'config', c), c);
    assertEqual(effectsNormalConfig(p(0.05), R, t), null, 'p-values have no sign');
    assertDeepEqual(effectGroupLines(p(0.05), 0.05, t, 'de'), ['effectsLimitP:{"alpha":"0,05"}', 'effectsScaleP']);
  });

  test('without a limit no line; without effects no chart', () => {
    assertDeepEqual(/** @type {any} */ (effectsParetoConfig(group(NO_LIMIT), R, t, 'de')).moduleRefLines, []);
    assertEqual(effectsParetoConfig(group({ reason: 'noNoise', limit: null, effects: [] }), R, t, 'de'), null);
  });
});

suite('regression: the chart widgets accept the configurations', () => {
  for (const [name, g] of Object.entries({ lenth: group(), t: group({ method: 't', pse: null }), 'no limit': group({ limit: null, pse: null }) })) {
    test(name, () => {
      const pareto = effectsParetoConfig(g, R, t, 'de');
      const normal = effectsNormalConfig(g, R, t);
      assertDeepEqual(checkValue(barChart.props.config, 'config', pareto), pareto);
      assertDeepEqual(checkValue(scatterChart.props.config, 'config', normal), normal);
    });
  }
});

suite('regression: normal plot of the effects', () => {
  const series = (/** @type {any} */ c) => Object.fromEntries(c.series.map((/** @type {any} */ s) => [s.key, s]));

  test('signed values in ascending order against normal quantiles', () => {
    const s = series(effectsNormalConfig(group(), R, t));
    const q = normalOrderStatistics(4);
    assertDeepEqual([s.significant.x, s.other.x], [[-8], [-0.5, 1, 2]]);
    assertClose(s.significant.y[0], q[0], 1e-12);
    s.other.y.forEach((/** @type {number} */ v, /** @type {number} */ i) => assertClose(v, q[i + 1], 1e-12));
    assertDeepEqual([s.significant.symbol, s.other.symbol], ['square', 'circle']);
    assertDeepEqual(s.significant.labels, ['A']);
    assertTrue(!s.other.labels);
  });

  test('the line goes through 0 with the slope of the noise', () => {
    const slope = (/** @type {any} */ g) => { const { x, y } = series(effectsNormalConfig(g, R, t)).ref; return (y[1] - y[0]) / (x[1] - x[0]); };
    assertClose(slope(group()), 2, 1e-9);
    assertClose(slope(group({ method: 't', pse: null })), 1, 1e-9);
    const { x, y } = series(effectsNormalConfig(group(), R, t)).ref;
    assertClose(y[0] - 2 * x[0], 0, 1e-9);
  });

  test('fewer than three effects: no plot', () => {
    assertEqual(effectsNormalConfig(group(NO_LIMIT), R, t), null);
  });
});

suite('regression: texts beside the effects', () => {
  test('limit after Lenth, limit of t, few degrees of freedom', () => {
    const one = (/** @type {any} */ g) => effectGroupLines(g, 0.05, t, 'de');
    assertDeepEqual(one(group()), ['effectsLimitLenth:{"limit":"3,0000","pse":"0,5000","alpha":"5 %"}']);
    assertDeepEqual(effectGroupLines(group(), 0.025, t, 'de'), ['effectsLimitLenth:{"limit":"3,0000","pse":"0,5000","alpha":"2,5 %"}'], 'alpha keeps its decimals');
    assertDeepEqual(one(group({ method: 't', pse: null, df: 13 })), ['effectsLimitT:{"limit":"3,0000","df":"13","alpha":"5 %"}']);
    assertDeepEqual(one(group({ method: 't', pse: null, df: 1 })).slice(1), ['effectsFewDf']);
    assertDeepEqual(one(group(NO_LIMIT)), ['effectsReason_tooFewEffects']);
  });

  test('reasons for the whole model and omitted terms', () => {
    const e = { reason: null, missing: [], omitted: [], groups: [] };
    assertDeepEqual(effectsLines(null, t), []);
    assertDeepEqual(effectsLines(/** @type {any} */ ({ ...e, reason: 'hierarchy', missing: ['B'] }), t), ['effectsReason_hierarchy:{"terms":"B"}']);
    assertDeepEqual(effectsLines(/** @type {any} */ ({ ...e, reason: 'unbalanced' }), t), ['effectsReason_unbalanced:{"terms":""}']);
    assertDeepEqual(effectsLines(/** @type {any} */ ({ ...e, omitted: ['G'] }), t), ['effectsOmitted:{"terms":"G"}', 'effectsCenteredOnly']);
  });

  test('the tab stands second, for several X with terms', () => {
    const r = { multiX: true, xCount: 2, spec: { terms: [{}] } };
    assertEqual(tabsOf(r, t)[1].id, 'effects');
    assertTrue(!tabsOf({ ...r, xCount: 1 }, t).some((x) => x.id === 'effects'));
    assertTrue(!tabsOf({ ...r, spec: { terms: [] } }, t).some((x) => x.id === 'effects'));
  });
});
