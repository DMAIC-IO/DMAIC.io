/**
 * D.Mike — MSA Typ 6 Engine (msa-typ6-engine.js)
 * Measure phase: Stabilität / Langzeitverhalten.
 *
 * Dünner Wrapper um control-chart-engine.js: nutzt SPC_CONSTANTS,
 * computeIMR, computeXbarR und evaluateNelsonRules; MSA-spezifisch sind
 * hier nur die Grenzen-Modus-Unterscheidung (from-study vs. given),
 * der Drift-Test (Linear-Regression + t-Test) und die MSA-Ampel.
 */

import {
  SPC_CONSTANTS, computeIMR, computeXbarR, evaluateNelsonRules, NELSON_RULES,
} from './control-chart-engine.js';
import { tPValue, tInv } from './math-utils.js';

/**
 * Default tests of the stability study: 1–6. Deliberately its own constant —
 * the control chart switched to Minitab's test 1 only (E-005), the MSA
 * Typ 6 judgement was specified with tests 1–6.
 */
export const DEFAULT_ENABLED_RULES = [1, 2, 3, 4, 5, 6];

const VALID_ALPHAS = new Set([0.01, 0.05, 0.10]);
const VALID_CHART_TYPES = new Set(['i-mr', 'xbar-r']);
const MIN_BASELINE = 5;
const MIN_POINTS_IMR = 10;
const MIN_SUBGROUPS_XBARR = 5;
const MIN_SUBGROUP_SIZE = 2;
const MAX_SUBGROUP_SIZE = 25;

/**
 * Validate raw analyze() input for MSA Typ 6 (Stabilität).
 * @param {object} inputs {chartType, values, subgroups?, limitsMode, mu0?, sigma0?, baselineK?, alpha, enabledRules}
 * @returns {{ok: true} | {ok: false, code: string, params?: object}}
 */
export function validate(inputs) {
  if (!inputs || !Array.isArray(inputs.values) || inputs.values.length === 0) {
    return { ok: false, code: 'E_NO_VALUES' };
  }
  if (!VALID_CHART_TYPES.has(inputs.chartType)) {
    return { ok: false, code: 'E_INVALID_CHART_TYPE' };
  }
  if (!VALID_ALPHAS.has(inputs.alpha)) {
    return { ok: false, code: 'E_INVALID_ALPHA' };
  }

  if (inputs.chartType === 'i-mr') {
    if (inputs.values.length < MIN_POINTS_IMR) {
      return { ok: false, code: 'E_TOO_FEW_POINTS', params: { min: MIN_POINTS_IMR } };
    }
  } else {
    // xbar-r
    if (!Array.isArray(inputs.subgroups) || inputs.subgroups.length !== inputs.values.length) {
      return { ok: false, code: 'E_SUBGROUP_MISMATCH' };
    }
    const sizes = new Map();
    for (const sg of inputs.subgroups) sizes.set(sg, (sizes.get(sg) || 0) + 1);
    const uniqSizes = new Set(sizes.values());
    if (uniqSizes.size > 1) return { ok: false, code: 'E_UNEQUAL_SUBGROUP_SIZES' };
    const n = [...uniqSizes][0];
    if (n < MIN_SUBGROUP_SIZE || n > MAX_SUBGROUP_SIZE) {
      return { ok: false, code: 'E_SUBGROUP_SIZE_OUT_OF_RANGE', params: { n, min: MIN_SUBGROUP_SIZE, max: MAX_SUBGROUP_SIZE } };
    }
    if (sizes.size < MIN_SUBGROUPS_XBARR) {
      return { ok: false, code: 'E_TOO_FEW_POINTS', params: { min: MIN_SUBGROUPS_XBARR } };
    }
  }

  if (inputs.limitsMode === 'given') {
    if (!Number.isFinite(inputs.mu0) || !Number.isFinite(inputs.sigma0) || inputs.sigma0 <= 0) {
      return { ok: false, code: 'E_GIVEN_LIMITS_INVALID' };
    }
  } else if (inputs.limitsMode === 'from-study') {
    const k = inputs.baselineK;
    if (!Number.isInteger(k) || k < MIN_BASELINE) {
      return { ok: false, code: 'E_BASELINE_TOO_SMALL', params: { min: MIN_BASELINE } };
    }
    const availableUnits = inputs.chartType === 'i-mr'
      ? inputs.values.length
      : new Set(inputs.subgroups).size;
    if (k > availableUnits) {
      return { ok: false, code: 'E_BASELINE_EXCEEDS_DATA', params: { k, available: availableUnits } };
    }
  } else {
    return { ok: false, code: 'E_INVALID_LIMITS_MODE' };
  }

  return { ok: true };
}

/**
 * Group a flat values array by subgroup id, preserving first-seen order of
 * the ids (not a numeric/lexical sort — the id sequence in `subgroups`
 * defines group order).
 * @param {number[]} values
 * @param {Array} subgroups — subgroup id per value, same length as values
 * @returns {number[][]}
 */
function _groupInOrder(values, subgroups) {
  const groups = [];
  const seen = [];
  for (let i = 0; i < values.length; i++) {
    const sg = subgroups[i];
    let idx = seen.indexOf(sg);
    if (idx === -1) { seen.push(sg); groups.push([]); idx = seen.length - 1; }
    groups[idx].push(values[i]);
  }
  return groups;
}

/**
 * Compute control limits for the primary/secondary chart pair, for both
 * chart types (I-MR, X̄-R) and both limits modes (from-study, given).
 *
 * `given` mode formulas are computed directly from µ₀/σ₀ — no
 * delegation. `from-study` mode delegates the baseline aggregation to
 * {@link computeIMR}/{@link computeXbarR} in control-chart-engine.js.
 *
 * Note on X̄-R from-study UCL/LCL: computeXbarR's own subchart limits use
 * the tabulated A2 constant (rounded to 3 decimals), which is precise
 * enough for shop-floor SPC but not for the fixture's 1e-9 tolerance. Since
 * computeXbarR's `sigma` field is already the exact d2-derived σ_x̄, we
 * recompute UCL/LCL here as cl ± 3·σ_x̄ instead of trusting the A2-based
 * limits — mathematically equivalent, just not rounded through A2.
 *
 * @param {object} inputs see validate()
 * @returns {{chartType: string, n: number, primary: object, secondary: object}}
 */
function _computeLimits(inputs) {
  const { chartType, values, subgroups, limitsMode, mu0, sigma0 } = inputs;

  if (chartType === 'i-mr') {
    if (limitsMode === 'given') {
      const cl = mu0, sigma = sigma0;
      const ucl = cl + 3 * sigma, lcl = cl - 3 * sigma;
      const mrCl = SPC_CONSTANTS.d2[2] * sigma;
      const mrUcl = SPC_CONSTANTS.D4[2] * mrCl;
      const mrLcl = SPC_CONSTANTS.D3[2] * mrCl; // 0.000 for n=2 but consistent
      const secondary = values.map((v, i) => (i === 0 ? null : Math.abs(v - values[i - 1])));
      return {
        chartType, n: 1,
        primary:   { series: values.slice(), cl, ucl, lcl, sigma },
        secondary: { series: secondary,      cl: mrCl, ucl: mrUcl, lcl: mrLcl },
      };
    }
    // from-study — baselineK is a count of baseline units, which is exactly
    // what computeIMR's `baselineEnd` expects for I-MR (index == count here).
    const imr = computeIMR(values, undefined, inputs.baselineK, null, undefined);
    return {
      chartType, n: 1,
      primary:   { series: values.slice(), cl: imr.subcharts.i.cl, ucl: imr.subcharts.i.ucl, lcl: imr.subcharts.i.lcl, sigma: imr.subcharts.i.sigma },
      secondary: { series: imr.subcharts.mr.values, cl: imr.subcharts.mr.cl, ucl: imr.subcharts.mr.ucl, lcl: imr.subcharts.mr.lcl },
    };
  }

  // xbar-r — validate() already guarantees equal subgroup sizes.
  const groupSize = subgroups.filter(s => s === subgroups[0]).length;

  if (limitsMode === 'given') {
    const cl = mu0;
    const sigmaXbar = sigma0 / Math.sqrt(groupSize);
    const ucl = cl + 3 * sigmaXbar, lcl = cl - 3 * sigmaXbar;
    const rCl = SPC_CONSTANTS.d2[groupSize] * sigma0;
    const rUcl = SPC_CONSTANTS.D4[groupSize] * rCl, rLcl = SPC_CONSTANTS.D3[groupSize] * rCl;
    const groups = _groupInOrder(values, subgroups);
    const xbars = groups.map(g => g.reduce((a, b) => a + b, 0) / g.length);
    const rs    = groups.map(g => Math.max(...g) - Math.min(...g));
    return {
      chartType, n: groupSize,
      primary:   { series: xbars, cl, ucl, lcl, sigma: sigmaXbar },
      secondary: { series: rs,    cl: rCl, ucl: rUcl, lcl: rLcl },
    };
  }

  // from-study — baselineK counts baseline subgroups; computeXbarR's
  // baselineEnd is a flat raw-value index, so multiply by groupSize.
  const xbarR = computeXbarR(values, groupSize, inputs.baselineK * groupSize, null, undefined);
  const cl = xbarR.subcharts.xbar.cl;
  const sigma = xbarR.subcharts.xbar.sigma; // already σ_x̄ = R̄/(d2·√n) — no further division
  return {
    chartType, n: groupSize,
    primary:   { series: xbarR.subcharts.xbar.values, cl, ucl: cl + 3 * sigma, lcl: cl - 3 * sigma, sigma },
    secondary: { series: xbarR.subcharts.r.values, cl: xbarR.subcharts.r.cl, ucl: xbarR.subcharts.r.ucl, lcl: xbarR.subcharts.r.lcl },
  };
}

/** Milliseconds per day. */
const DAY_MS = 86400000;

/** @param {unknown} v @returns {number} a time as number (text as date), NaN when missing or unreadable */
function _timeOf(v) {
  if (v == null || v === '') return NaN;
  return typeof v === 'string' ? Date.parse(v) : Number(v);
}

/**
 * Time axis of the drift regression, one entry per point of the location
 * chart: dates as days since the first one, numbers as they are, without
 * timestamps the running number from 1. For X̄-R the mean of the subgroup's
 * times. NaN where no time is readable.
 * @param {{ chartType: string, values: number[], subgroups?: any[]|null, timestamps?: any[]|null }} inputs
 * @returns {{ t: number[], start: number|null }} `start`: the first date in
 *   milliseconds, null when the axis holds no dates
 */
export function driftAxis({ chartType, values, subgroups, timestamps }) {
  const grouped = chartType === 'xbar-r';
  if (!Array.isArray(timestamps)) {
    const points = grouped ? new Set(subgroups).size : values.length;
    return { t: Array.from({ length: points }, (_, i) => i + 1), start: null };
  }
  let t = timestamps.map(_timeOf);
  if (grouped) {
    t = _groupInOrder(t, subgroups).map((g) => {
      const known = g.filter(Number.isFinite);
      return known.length ? known.reduce((a, b) => a + b, 0) / known.length : NaN;
    });
  }
  if (!timestamps.some((v) => typeof v === 'string')) return { t, start: null };
  const start = t.reduce((a, b) => (b < a ? b : a), Infinity);
  return { t: t.map((ms) => (ms - start) / DAY_MS), start };
}

/**
 * Time per point as shown with a rule violation: for I-MR the timestamp as
 * given, for X̄-R the mean of the subgroup (dates as YYYY-MM-DD).
 * @param {object} inputs see validate()
 * @param {{ t: number[], start: number|null }} axis
 * @returns {Array<number|string|null>}
 */
function _pointTimes(inputs, { t, start }) {
  if (Array.isArray(inputs.timestamps) && inputs.chartType === 'i-mr') return inputs.timestamps;
  return t.map((v) => {
    if (!Number.isFinite(v)) return null;
    return start === null ? v : new Date(start + v * DAY_MS).toISOString().slice(0, 10);
  });
}

/**
 * Why the time axis allows no drift test.
 * @param {{ t: number[] }} axis see {@link driftAxis}
 * @returns {string|null} warning code, null when the test is possible
 */
function _noDriftTest(axis) {
  const t = axis.t.filter(Number.isFinite);
  if (!t.length) return 'W_DRIFT_NO_TIMES';
  if (t.length < 3) return 'W_DRIFT_TOO_FEW_TIMES';
  return t.every((v) => v === t[0]) ? 'W_DRIFT_EQUAL_TIMES' : null;
}

/**
 * Drift-Test: einfache lineare Regression des Primär-Kennwerts über die
 * Zeitachse `t`, gefolgt von einem zweiseitigen t-Test auf β₁ = 0. Points
 * without a readable time stay out; with fewer than three points or a single
 * time there is no test, and every figure is null (reason: {@link _noDriftTest}).
 * Formeln decken sich mit `scipy.stats.linregress` — Referenz
 * für den Fixture-Generator.
 * @param {number[]} series — Primär-Serie (i-Werte bzw. x̄-Werte)
 * @param {{ t: number[], start: number|null }} axis — Zeitachse, siehe {@link driftAxis}
 * @param {number} alpha — Signifikanzniveau (0.01 | 0.05 | 0.10)
 * @param {string} tScale — 'timestamp', falls die Zeitachse aus echten
 *   Timestamps stammt, sonst 'index' (1..N Punkt-Reihenfolge)
 * @returns {{slope:number|null, se:number|null, tStat:number|null, df:number|null,
 *   pValue:number|null, ciSlope:[number,number]|null, intercept:number|null,
 *   slopeUnit:string, tScale:string}} `tStat` is also null for a perfect line
 */
function _driftTest(series, axis, alpha, tScale) {
  const slopeUnit = axis.start === null ? 'unit/point' : 'unit/day';
  if (_noDriftTest(axis)) {
    return {
      slope: null, se: null, tStat: null, df: null, pValue: null,
      ciSlope: null, intercept: null, slopeUnit, tScale,
    };
  }
  const t = axis.t.filter(Number.isFinite);
  const y = series.filter((_, i) => Number.isFinite(axis.t[i]));
  const N = y.length;
  const tBar = t.reduce((a, b) => a + b, 0) / N;
  const yBar = y.reduce((a, b) => a + b, 0) / N;
  let Stt = 0, Sty = 0;
  for (let i = 0; i < N; i++) {
    Stt += (t[i] - tBar) ** 2;
    Sty += (t[i] - tBar) * (y[i] - yBar);
  }
  const slope = Sty / Stt;
  const intercept = yBar - slope * tBar;
  let rss = 0;
  for (let i = 0; i < N; i++) rss += (y[i] - intercept - slope * t[i]) ** 2;
  const df = N - 2;
  const se = Math.sqrt(rss / df / Stt);
  // Without scatter around the line, t is infinite (a slope) or 0 (none).
  const perfect = se === 0 && slope !== 0;
  const tStat = se > 0 ? slope / se : 0;
  const pValue = perfect ? 0 : tPValue(tStat, df);
  const tCrit = tInv(1 - alpha / 2, df);
  return {
    slope, se, tStat: perfect ? null : tStat, df, pValue,
    ciSlope: [slope - tCrit * se, slope + tCrit * se],
    intercept, slopeUnit, tScale,
  };
}

/**
 * Ampel-Bewertung (Verdikt) aus Nelson-Verletzungen und Drift-Test. `stable` nur bei 0 Verletzungen und ohne signifikanten
 * Drift; `unstable` bei ≥ 3 Verletzungen oder starkem Trend (p < α/10);
 * alles dazwischen ist `marginal`. `driver` benennt den Ausschlag-Grund für
 * UI-Text (Interpretation-Textbaustein). Without a drift test the rule
 * violations alone decide.
 * @param {Array} ruleViolations — aufbereitete Verletzungen aus analyze()
 * @param {object} drift — Rückgabe von _driftTest()
 * @param {number} alpha — Signifikanzniveau
 * @returns {{level:string, driver:string, nelsonCount:number, driftP:number|null,
 *   thresholds:{nelsonUnstable:number, driftStrong:number, alpha:number}}}
 */
function _verdict(ruleViolations, drift, alpha) {
  const nelsonCount = ruleViolations.length;
  const strong = alpha / 10;
  const nelsonBad = nelsonCount >= 3;
  const driftStrong = drift.pValue !== null && drift.pValue < strong;
  const driftAny = drift.pValue !== null && drift.pValue < alpha;
  const thresholds = { nelsonUnstable: 3, driftStrong: strong, alpha };

  if (nelsonCount === 0 && !driftAny) {
    return { level: 'stable', driver: 'none', nelsonCount, driftP: drift.pValue, thresholds };
  }
  if (nelsonBad || driftStrong) {
    let driver = 'both';
    if (nelsonBad && !driftStrong) driver = 'nelson';
    else if (!nelsonBad && driftStrong) driver = 'drift';
    return { level: 'unstable', driver, nelsonCount, driftP: drift.pValue, thresholds };
  }
  const driver = nelsonCount > 0 ? 'nelson' : 'drift';
  return { level: 'marginal', driver, nelsonCount, driftP: drift.pValue, thresholds };
}

/**
 * Aggregate `meta.warnings`: Basis zu klein
 * (`W_BASELINE_LT_20`), nicht-monotone Zeitstempel
 * (`W_TIMESTAMPS_NON_MONOTONIC`; the data keeps its row order), no drift test
 * possible (`W_DRIFT_…`, see {@link _noDriftTest}), oder Nelson-Verletzung innerhalb der
 * Basis-Untergruppen (`W_LIMITS_FROM_UNSTABLE_BASELINE`, Grenzen ggf.
 * kontaminiert).
 * @param {object} inputs see validate()
 * @param {object} limits Rückgabe von _computeLimits(inputs) (derzeit ungenutzt,
 *   für künftige limits-abhängige Warnungen im Signature behalten)
 * @param {Array} ruleViolations — aufbereitete Verletzungen aus analyze()
 * @param {{ t: number[] }} axis see {@link driftAxis}
 * @returns {Array<{code:string, params?:object}>}
 */
function _warnings(inputs, limits, ruleViolations, axis) {
  const w = [];
  if (inputs.limitsMode === 'from-study' && inputs.baselineK < 20) {
    w.push({ code: 'W_BASELINE_LT_20', params: { k: inputs.baselineK } });
  }
  if (Array.isArray(inputs.timestamps)) {
    const ts = inputs.timestamps.map(_timeOf).filter(Number.isFinite);
    const monotonic = ts.every((v, i) => i === 0 || v >= ts[i - 1]);
    if (!monotonic) w.push({ code: 'W_TIMESTAMPS_NON_MONOTONIC' });
    const noTest = _noDriftTest(axis);
    if (noTest) w.push({ code: noTest });
  }
  if (inputs.limitsMode === 'from-study') {
    const inBase = ruleViolations.some(v => v.primaryIndex < inputs.baselineK);
    if (inBase) w.push({ code: 'W_LIMITS_FROM_UNSTABLE_BASELINE' });
  }
  return w;
}

/**
 * Analyze stability data (I-MR or Xbar-R) for MSA Typ 6.
 * Grenzen-Berechnung (from-study + given) und Nelson-Regel-Aggregation
 * landen hier, ebenso der Drift-Test; Verdict/Ampel folgen in Task 6.
 * @param {object} inputs see validate()
 * @returns {object} throws Error(code) on invalid input
 */
export function analyze(inputs) {
  const v = validate(inputs);
  if (!v.ok) { const e = new Error(v.code); e.code = v.code; e.params = v.params; throw e; }
  const limits = _computeLimits(inputs);

  // Only a missing list means "use the defaults" — an empty one is the user
  // deliberately switching every test off and must check nothing.
  const enabled = Array.isArray(inputs.enabledRules)
    ? inputs.enabledRules : DEFAULT_ENABLED_RULES;
  const primaryViolations = evaluateNelsonRules(
    // Every point of a pattern: the verdict counts the affected points.
    limits.primary.series, limits.primary.cl, limits.primary.sigma, enabled, undefined, 'run',
  );
  const byIndex = new Map();
  for (const viol of primaryViolations) {
    if (!byIndex.has(viol.index)) byIndex.set(viol.index, new Set());
    byIndex.get(viol.index).add(viol.ruleId);
  }
  const axis = driftAxis(inputs);
  const times = _pointTimes(inputs, axis);
  const ruleViolations = [...byIndex.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([i, rules]) => ({
      primaryIndex: i, time: times[i], value: limits.primary.series[i],
      ruleIds: [...rules].sort((a, b) => a - b),
    }));
  const tScale = Array.isArray(inputs.timestamps) ? 'timestamp' : 'index';
  const drift = _driftTest(limits.primary.series, axis, inputs.alpha, tScale);

  const verdict = _verdict(ruleViolations, drift, inputs.alpha);
  const warnings = _warnings(inputs, limits, ruleViolations, axis);
  // "no significant drift" may only be said after a test
  const reason = drift.pValue === null && verdict.level !== 'unstable' ? 'noDriftTest' : verdict.driver;
  const interpretation = {
    textKey: `modules.msa-typ6.interpretation.${verdict.level}.${reason}`,
    params: {
      nelsonCount: verdict.nelsonCount,
      driftP: verdict.driftP?.toFixed(4) ?? null,
      slope: drift.slope?.toFixed(4) ?? null,
    },
  };

  return {
    meta: {
      chartType: limits.chartType, limitsMode: inputs.limitsMode, n: limits.n,
      subgroupCount: limits.primary.series.length, pointCount: inputs.values.length,
      baselineK: inputs.baselineK, warnings,
    },
    primary:   { ...limits.primary, label: inputs.chartType === 'i-mr' ? 'i' : 'xbar', violations: primaryViolations },
    secondary: { ...limits.secondary, label: inputs.chartType === 'i-mr' ? 'MR' : 'R' },
    drift,
    ruleViolations,
    verdict,
    interpretation,
  };
}

export { NELSON_RULES };
