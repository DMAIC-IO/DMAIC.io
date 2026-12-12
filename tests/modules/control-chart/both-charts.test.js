/**
 * Control chart for variables: a signal on the second subchart (MR, R, S)
 * counts like one on the first — in the result, the points, the figures, the
 * violation list and the dashboard tile. Data: equal subgroup means, one
 * subgroup with a wide range, so only the dispersion chart signals.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../../test-utils.js';
import { inputsOf, analyzeWith, computeChart, resultOf, pointsOf, allViolations } from '../../../js/modules/control-chart/domain/analyze.js';
import { kpiOf, chartViewsOf, violationRowsOf } from '../../../js/modules/control-chart/viewmodel/present.js';
import { LEGACY, LEGACY_XBAR } from './migrations.test.js';

const t = (key, params) => (params ? `${key}${JSON.stringify(params)}` : key);

/** Twelve subgroups of five around 10; subgroup 8 (index 7) spreads ten times as wide. */
const WIDE_RANGE = Array.from({ length: 12 }, (_, g) => {
  const w = g === 7 ? 1 : 0.1;
  return [10 - w, 10 - w / 2, 10, 10 + w / 2, 10 + w];
}).flat();

const modelOf = (base, over) => ({
  ...base, baselineCount: null, stagesText: '', usl: null, lsl: null, annotations: {}, subgroupAnnotations: {}, frozenLimits: null, ...over,
});
/** The analysis as `analyze` computes it, without its memo. */
const run = (model, values) => /** @type {any} */ (analyzeWith(computeChart, inputsOf(model, { values: () => values })));

const XBAR = modelOf(LEGACY_XBAR, { chartTypeId: 'xbar-r', subgroupSize: 5, enabledRules: [1] });

suite('control-chart: signals of the second subchart count', () => {
  for (const [type, second] of [['xbar-r', 'r'], ['xbar-s', 's']]) {
    test(`${type}: only the dispersion chart signals`, () => {
      const model = { ...XBAR, chartTypeId: type };
      const a = run(model, WIDE_RANGE);
      assertEqual(a.status, 'ok');
      assertDeepEqual(a.primaryViolations, [], 'the means are equal');
      const r = resultOf(a);
      assertDeepEqual(r.violations, [{ index: 7, ruleId: 1, subchart: second }]);
      assertDeepEqual(r.signals, [7]);
      assertDeepEqual(pointsOf(a).flatMap((p, i) => (p.signal ? [i] : [])), [7]);
      const kpi = kpiOf(a, t, 'en');
      assertEqual(kpi.violations, 1);
      assertEqual(kpi.violationsClass, 'dmike-kpi--bad');
      assertDeepEqual(violationRowsOf(a, {}, t, t).map((v) => [v.index, v.ruleId, v.chart]), [[7, 1, `chartName_${second}`]]);
    });
  }

  test('badges and marked points stay per subchart', () => {
    const a = run(XBAR, WIDE_RANGE);
    const views = /** @type {any} */ (chartViewsOf(a, XBAR, 'x', t, 'en'));
    assertEqual(views.xbar.badge.text, 'stable');
    assertEqual(views.r.badge.text, 'unstable{"count":1}');
    assertDeepEqual([views.xbar.config.violationIndices, views.r.config.violationIndices], [[], [7]]);
  });

  test('a point signalling on both charts counts once, with one row per chart', () => {
    const model = modelOf(LEGACY, { chartTypeId: 'i-mr', subgroupSize: 1, enabledRules: [1] });
    const values = Array.from({ length: 25 }, (_, i) => (i === 12 ? 20 : 10 + (i % 2) * 0.1));
    const a = run(model, values);
    const r = resultOf(a);
    assertDeepEqual(r.violations.filter((v) => v.index === 12).map((v) => v.subchart), ['i', 'mr']);
    assertTrue(r.signals.length < r.violations.length);
    assertDeepEqual(r.signals, [12, 13]);
    assertEqual(kpiOf(a, t, 'en').violations, 2);
  });

  test('allViolations: once per point, rule and chart, sorted by point, first chart first', () => {
    const a = /** @type {any} */ ({
      ct: { subcharts: [{ id: 'i' }, { id: 'mr' }] },
      primaryViolations: [{ index: 5, ruleId: 2 }, { index: 1, ruleId: 1 }, { index: 5, ruleId: 2 }],
      secondaryViolations: [{ index: 5, ruleId: 2 }, { index: 1, ruleId: 3 }],
    });
    assertDeepEqual(allViolations(a), [
      { index: 1, ruleId: 1, subchart: 'i' }, { index: 1, ruleId: 3, subchart: 'mr' },
      { index: 5, ruleId: 2, subchart: 'i' }, { index: 5, ruleId: 2, subchart: 'mr' },
    ]);
  });

  test('without any violation the process is reported stable', () => {
    const a = run({ ...XBAR, enabledRules: [] }, WIDE_RANGE);
    assertDeepEqual([allViolations(a), resultOf(a).signals, kpiOf(a, t, 'en').violations], [[], [], 0]);
  });
});
