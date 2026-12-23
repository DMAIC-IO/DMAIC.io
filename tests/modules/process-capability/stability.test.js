/**
 * Process capability: control charts behind the stability statement
 * (domain/stability.js) and `stability` of the analysis.
 */
import { suite, test, assertAlmostEqual, assertEqual, assertDeepEqual, assertTrue } from '../../test-utils.js';
import { chartGroups, controlCharts, stabilityOf } from '../../../js/modules/process-capability/domain/stability.js';
import { analyze } from '../../../js/modules/process-capability/domain/analyze.js';
import { State } from '../../../js/modules/process-capability/domain/model.js';
import { boxCoxCapability, quantileCapability } from '../../../js/engines/nonnormal-capability-engine.js';
import { computeIMR } from '../../../js/engines/control-chart-engine.js';
import { estimateSigmaWithin, splitSubgroups } from '../../../js/engines/sigma-within-engine.js';

const piston = await (await fetch(new URL('../../gold-standards/capability/dataset-pistonrings.json', import.meta.url))).json();
const mean = (x) => x.reduce((a, b) => a + b, 0) / x.length;
/** Charts of the groups with σ within by an estimator, as the analysis draws them. */
const charts = (groups, method) => {
  const { sigma, method: used } = estimateSigmaWithin(groups, { method });
  return controlCharts(groups, { mean: mean(groups.flat()), sigma, method: used });
};
const fives = splitSubgroups(piston.values, { size: 5 });
const analysisOf = (values, params = {}) => {
  const base = new State().toJSON();
  const m = State.fromJSON({ ...base, embeddedValues: values, params: { ...base.params, lsl: 1, usl: 200, ...params } });
  return analyze(m, { values: () => null, name: () => null });
};

suite('process-capability: control charts, piston rings 25 × 5 (reference recomputed with Python)', () => {
  test('X̄-R with R̄/d2', () => {
    const c = charts(fives, 'rbar');
    assertEqual(c.chartType, 'xbar-r');
    assertEqual(c.first.values.length, 25);
    assertAlmostEqual(c.first.cl[0], 74.001176, 1e-9);
    assertAlmostEqual(c.first.ucl[0], 74.014, 5e-4);
    assertAlmostEqual(c.first.lcl[0], 73.988, 5e-4);
    assertAlmostEqual(c.second.cl[0], 0.02276, 1e-6);
    assertAlmostEqual(c.second.ucl[0], 0.0481, 5e-5);
    assertEqual(c.second.lcl[0], 0);
    assertDeepEqual(stabilityOf(c), { status: 'stable', chartType: 'xbar-r', signals: [], signalsDispersion: [] });
  });
  test('X̄-S with S̄/c4', () => {
    const c = charts(fives, 'sbar');
    assertEqual(c.chartType, 'xbar-s');
    assertAlmostEqual(c.first.ucl[0], 74.014364, 1e-6);
    assertAlmostEqual(c.first.lcl[0], 73.987988, 1e-6);
    assertAlmostEqual(c.second.cl[0], 0.00924004, 1e-6); // the engine tables c4 with four digits
    assertAlmostEqual(c.second.ucl[0], 0.01930242, 5e-6);
  });
  test('the pooled σ of Cpk sets the limits: x̿ ± 3σ/√n, d2σ and (d2 + 3·d3)σ', () => {
    const sigma = 0.009887547210159326; // qcc::process.capability
    const c = charts(fives);
    assertEqual(c.chartType, 'xbar-r');
    assertAlmostEqual(c.first.ucl[0], 74.001176 + (3 * sigma) / Math.sqrt(5), 1e-9);
    assertAlmostEqual(c.second.cl[0], 2.326 * sigma, 1e-9);
    assertAlmostEqual(c.second.ucl[0], (2.326 + 3 * 0.8641) * sigma, 3e-5); // the engine tables D4 with three decimals
  });
  test('individuals equal the I-MR chart of the engine', () => {
    const c = charts(piston.values.map((v) => [v]));
    const { i, mr } = computeIMR(piston.values, 1).subcharts;
    assertEqual(c.chartType, 'i-mr');
    assertDeepEqual(c.first.values, i.values);
    assertDeepEqual(c.second.values, mr.values);
    for (const [got, want] of [[c.first, i], [c.second, mr]]) {
      for (const k of ['cl', 'ucl', 'lcl']) assertAlmostEqual(got[k][0], want[k], 1e-9);
    }
  });
});

suite('process-capability: which chart, unequal subgroups', () => {
  test('R up to 8 values, S above', () => {
    const x = Array.from({ length: 36 }, (_, i) => 10 + ((i * 7) % 11) / 10);
    assertEqual(charts(splitSubgroups(x, { size: 8 })).chartType, 'xbar-r');
    assertEqual(charts(splitSubgroups(x, { size: 9 })).chartType, 'xbar-s');
    assertEqual(charts(splitSubgroups(x, { size: 9 }), 'rbar').chartType, 'xbar-r');
  });
  test('limits follow the size of each subgroup; a single value has no range and finite limits', () => {
    const c = controlCharts([[1], [1, 2, 3, 4], [2, 3], [5]], { mean: 2, sigma: 1, method: 'pooled' });
    assertDeepEqual(c.first.values, [1, 2.5, 2.5, 5]);
    [5, 3.5, 2 + 3 / Math.SQRT2, 5].forEach((u, i) => assertAlmostEqual(c.first.ucl[i], u, 1e-9));
    assertDeepEqual(c.second.values, [null, 3, 1, null]);
    assertDeepEqual(c.second.cl, [2.059, 2.059, 1.128, 1.128]);
    assertTrue([...c.second.ucl, ...c.second.lcl].every(Number.isFinite));
  });
  test('more than 25 values in a subgroup: no charts, not testable', () => {
    const big = [Array.from({ length: 26 }, (_, i) => i % 5), [1, 2]];
    assertEqual(charts(big), null);
    assertDeepEqual(stabilityOf(null), { status: 'notTestable', chartType: null, signals: [], signalsDispersion: [] });
  });
  test('a single subgroup is drawn but not judged', () => {
    const s = stabilityOf(charts([[1, 2, 3]]));
    assertEqual(s.status, 'notTestable');
    assertEqual(s.chartType, 'xbar-r');
  });
});

suite('process-capability: stability', () => {
  const calm = Array.from({ length: 30 }, (_, i) => 50 + ((i * 7) % 11) / 10);
  test('an outlier signals on both charts, counted from 0', () => {
    const x = [...calm]; x[12] = 60;
    const s = analysisOf(x).stability;
    assertDeepEqual(s, { status: 'unstable', chartType: 'i-mr', signals: [12], signalsDispersion: [12, 13] });
  });
  test('verdict and figures do not depend on it; without a result it is null', () => {
    assertEqual(analysisOf(calm).stability.status, 'stable');
    assertEqual(analysisOf(calm, { lsl: null, usl: null }).stability, null);
    assertEqual(analysisOf(calm, { evaluation: 'weibull', lsl: null, usl: null }).stability, null);
  });
  test('26 values per subgroup keep the result', () => {
    const a = analysisOf([...calm, ...calm], { subgroupSize: 26 });
    assertTrue(a.result !== null);
    assertEqual(a.stability.chartType, null);
  });
});

suite('process-capability: scale of the charts', () => {
  const x = [0.4, 0.9, 1.3, 1.8, 2.2, 2.9, 3.7, 4.8, 6.1];
  const limits = { lsl: null, usl: 40, target: null };
  test('Box-Cox: transformed values with their mean and σ within', () => {
    const r = boxCoxCapability({ ...limits, confidence: 0.95, withinMethod: 'averageMR', unbiased: true, mrSpan: 2, subgroupSize: 1 }, 0, x);
    const g = chartGroups(x.map((v) => [v]), r);
    assertAlmostEqual(g.groups[3][0], Math.log(1.8), 1e-12);
    assertAlmostEqual(g.mean, r.transformed.xbar, 1e-12);
    assertAlmostEqual(g.sigma, r.transformed.sigmaWithin, 1e-12);
  });
  test('distribution: z values as individuals, even with a subgroup size', () => {
    const r = quantileCapability({ ...limits, distribution: 'exponential', params: { 'λ': 0.5 } }, x);
    const g = chartGroups([x], r);
    assertEqual(g.groups.length, 9);
    assertAlmostEqual(g.groups[0][0], -0.9105387, 1e-6); // Φ⁻¹(1 − e^−0.2)
    assertEqual(controlCharts(g.groups, g).chartType, 'i-mr');
  });
  test('a value beyond any z stays a point and a signal', () => {
    const wild = [...x, ...x, ...x, 1e9];
    const r = quantileCapability({ ...limits, distribution: 'exponential', params: { 'λ': 0.5 } }, wild);
    const g = chartGroups([wild], r);
    const c = controlCharts(g.groups, g);
    assertTrue(c.first.values.every(Number.isFinite));
    assertTrue(stabilityOf(c).signals.includes(27));
  });
});
