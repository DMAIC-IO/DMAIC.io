/**
 * D.Mike — Process capability: is the process stable? (domain/stability.js)
 *
 * The control charts behind the figures: values and tabled constants come from
 * the control chart engine, center line and width from the mean and the
 * σ within that Cpk uses. Drawn on the scale on which the values should be
 * normal, like the probability plot. Pure.
 */
import { applyGiven, evaluateNelsonRules, getChartType, SPC_CONSTANTS } from '../../../engines/control-chart-engine.js';
import { estimateSigmaWithin, isIndividuals } from '../../../engines/sigma-within-engine.js';
import { boxCox } from '../../../engines/box-cox-engine.js';
import { scaleValues } from './charts.js';

/** @typedef {{ values: Array<number|null>, cl: number[], ucl: number[], lcl: number[], sigma: number[] }} Subchart limits per point */
/** @typedef {{ chartType: 'i-mr'|'xbar-r'|'xbar-s', first: Subchart, second: Subchart }} Charts */
/** @typedef {{ groups: number[][], mean: number, sigma: number, method: string }} ChartInput */
/**
 * @typedef {object} Stability
 * @property {'stable'|'unstable'|'notTestable'} status
 * @property {'i-mr'|'xbar-r'|'xbar-s'|null} chartType
 * @property {number[]} signals
 * @property {number[]} signalsDispersion
 */

/** Largest subgroup with tabled constants. */
export const MAX_SUBGROUP = SPC_CONSTANTS.d2.length - 1;
/** Up to this size the range is the usual measure of spread, above it S (Minitab). */
const MAX_RANGE = 8;
/** Beyond this, Φ⁻¹ leaves the number range; the point stays on the chart. */
const MAX_Z = 40;
/** Points beyond the control limits, the only test (Minitab's default). */
const TESTS = [1];

const LIMITS = /** @type {const} */ (['cl', 'ucl', 'lcl', 'sigma']);

/**
 * Values, mean and σ of the charts for a result: as measured, after Box-Cox,
 * or the z values of a distribution, which knows no subgroups.
 * @param {number[][]} groups subgroups of the measured values
 * @param {any} result result of the analysis
 * @returns {ChartInput}
 */
export function chartGroups(groups, result) {
  const { transformed: tr } = result;
  if (tr) {
    const scaled = groups.map((g) => g.map((v) => boxCox(v, tr.lambda)));
    return { groups: scaled, mean: tr.xbar, sigma: tr.sigmaWithin, method: result.withinMethod };
  }
  if (!result.quantiles) return { groups, mean: result.xbar, sigma: result.sigmaWithin, method: result.withinMethod };
  const z = scaleValues(groups.flat(), result).map((v) => Math.max(-MAX_Z, Math.min(MAX_Z, v)));
  const singles = z.map((v) => [v]);
  const { sigma, method } = estimateSigmaWithin(singles, { method: 'averageMR' });
  return { groups: singles, mean: z.reduce((a, b) => a + b, 0) / z.length, sigma, method };
}

/** @param {number} largest @param {string} method @returns {'xbar-r'|'xbar-s'} */
function subgroupChart(largest, method) {
  if (method === 'rbar') return 'xbar-r';
  return method === 'sbar' || largest > MAX_RANGE ? 'xbar-s' : 'xbar-r';
}

/**
 * Location and dispersion chart of the subgroups with a given mean and σ.
 * Limits follow the size of each subgroup. A subgroup of one value has no
 * dispersion; the limits there are those of the subgroup before (at the start:
 * after) it.
 * @param {number[][]} groups
 * @param {{ mean: number, sigma: number, method: string }} given σ of the individual values and its estimator
 * @returns {Charts|null} `null` if a subgroup is larger than the tabled constants
 */
export function controlCharts(groups, { mean, sigma, method }) {
  const single = isIndividuals(groups);
  const largest = groups.reduce((max, g) => Math.max(max, g.length), 0);
  if (largest > MAX_SUBGROUP) return null;
  const chartType = single ? 'i-mr' : subgroupChart(largest, method);
  const type = /** @type {any} */ (getChartType(chartType));
  const [first, second] = type.subcharts.map((/** @type {{ id: string }} */ s) => s.id);
  const empty = { values: [], cl: 0, ucl: 0, lcl: 0, sigma: 0 };
  /** @type {Map<number, any>} */
  const bySize = new Map();
  const limitsAt = (/** @type {number} */ n) => {
    if (!bySize.has(n)) bySize.set(n, applyGiven(chartType, /** @type {any} */ ({ subcharts: { [first]: empty, [second]: empty } }), n, { mean, sigma }).subcharts);
    return bySize.get(n);
  };
  const build = (/** @type {string} */ id, /** @type {Array<number|null>} */ values, /** @type {number[]} */ sizes) =>
    /** @type {Subchart} */ ({ values, ...Object.fromEntries(LIMITS.map((k) => [k, sizes.map((n) => limitsAt(n)[id][k])])) });

  const sizes = groups.map((g) => g.length);
  if (single) {
    const { subcharts } = type.compute(groups.flat(), 1);
    return { chartType, first: build(first, subcharts[first].values, sizes), second: build(second, subcharts[second].values, sizes) };
  }
  const points = groups.map((g) => type.compute(g, g.length).subcharts);
  let size = /** @type {number} */ (sizes.find((n) => n > 1));
  const carried = sizes.map((n) => { if (n > 1) size = n; return size; });
  return {
    chartType,
    first: build(first, points.map((p) => p[first].values[0]), sizes),
    second: build(second, points.map((p, i) => (sizes[i] > 1 ? p[second].values[0] : null)), carried),
  };
}

/** @param {Subchart} c @returns {number[]} points beyond the limits, from 0 */
const beyond = (c) => evaluateNelsonRules(c.values, c.cl, c.sigma, TESTS).map((v) => v.index);

/**
 * What the charts say about the stability of the process.
 * @param {Charts|null} charts
 * @returns {Stability}
 */
export function stabilityOf(charts) {
  if (!charts) return { status: 'notTestable', chartType: null, signals: [], signalsDispersion: [] };
  const signals = beyond(charts.first);
  const signalsDispersion = beyond(charts.second);
  const testable = charts.first.values.length > 1;
  const status = !testable ? 'notTestable' : signals.length || signalsDispersion.length ? 'unstable' : 'stable';
  return { status, chartType: charts.chartType, signals, signalsDispersion };
}
