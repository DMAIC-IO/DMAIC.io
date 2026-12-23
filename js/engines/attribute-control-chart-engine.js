/**
 * D.Mike — Attribute Control Chart Engine (attribute-control-chart-engine.js)
 *
 * Pure SPC algorithms for attribute (count/proportion) control charts:
 *   p   — proportion defective, variable subgroup size
 *   np  — number defective,     constant subgroup size
 *   c   — defects per unit,     constant area of opportunity
 *   u   — defects per unit,     variable area of opportunity
 *
 * No DOM, no state — all functions stateless and testable.
 *
 * For variable-n charts (p, u), UCL/LCL/sigma are returned as arrays (one per
 * subgroup). For constant-n charts (np, c, and p/u with constant n), they are
 * returned as scalars (so the chart renderer can draw a single horizontal line).
 */

import { evaluatePatternRules } from './control-chart-engine.js';

// ── Chart Type Definitions ──

/**
 * @typedef {Object} AttributeChartResult
 * @property {(number|null)[]} values     — plotted statistic per subgroup (p, count, c, u)
 * @property {number} cl                  — center line
 * @property {number|number[]} ucl        — upper control limit (scalar OR per-point)
 * @property {number|number[]} lcl        — lower control limit (scalar OR per-point)
 * @property {number|number[]} sigma      — sigma estimate (scalar OR per-point)
 * @property {boolean} variableLimits     — true → ucl/lcl/sigma are arrays
 * @property {number[]} [n]               — subgroup sizes used (when variable)
 * @property {string} statistic           — 'proportion' | 'count' | 'rate'
 */

/**
 * @typedef {Object} AttributeChartTypeDef
 * @property {string} id
 * @property {boolean} requiresSampleSize  — true for p, u (subgroup size column needed)
 * @property {boolean} requiresConstantN   — true for np (single n input)
 * @property {function(Object): AttributeChartResult} compute
 */

/** @type {AttributeChartTypeDef[]} */
export const ATTRIBUTE_CHART_TYPES = [
  { id: 'p',  requiresSampleSize: true,  requiresConstantN: false, compute: (i) => computeP(i.defects, i.n, i.baselineEnd, i.given) },
  { id: 'np', requiresSampleSize: false, requiresConstantN: true,  compute: (i) => computeNP(i.defects, i.n, i.baselineEnd, i.given) },
  { id: 'c',  requiresSampleSize: false, requiresConstantN: false, compute: (i) => computeC(i.defects, i.baselineEnd, i.given) },
  { id: 'u',  requiresSampleSize: true,  requiresConstantN: false, compute: (i) => computeU(i.defects, i.n, i.baselineEnd, i.given) },
];

/**
 * Get attribute chart type definition by id.
 * @param {string} id
 * @returns {AttributeChartTypeDef|undefined}
 */
export function getAttributeChartType(id) {
  return ATTRIBUTE_CHART_TYPES.find(ct => ct.id === id);
}

// ── Helpers ──

/** Sum an array of numbers. */
function sum(arr) { let s = 0; for (let i = 0; i < arr.length; i++) s += arr[i]; return s; }

/**
 * Compute baseline aggregate p̄ = ΣD / Σn over the baseline window.
 * @private
 */
function _baselinePBar(defects, sizes, blEnd) {
  const dSum = sum(defects.slice(0, blEnd));
  const nSum = sum(sizes.slice(0, blEnd));
  return nSum > 0 ? dSum / nSum : 0;
}

// ── Compute Functions ──

/**
 * p-Chart (proportion defective). Subgroup sizes may vary.
 * @param {number[]} defects — count of defective units per subgroup
 * @param {number[]} sizes   — subgroup size n_i (must match defects.length)
 * @param {number} [baselineEnd] — index after last baseline subgroup (defaults to all)
 * @param {number|null} [given] — known fraction p used instead of the estimate p̄
 * @returns {AttributeChartResult}
 */
export function computeP(defects, sizes, baselineEnd, given) {
  if (!Array.isArray(defects) || !Array.isArray(sizes) || defects.length !== sizes.length) {
    throw new Error('computeP: defects and sizes must be equal-length arrays');
  }
  const k = defects.length;
  const blEnd = baselineEnd && baselineEnd > 0 ? Math.min(baselineEnd, k) : k;

  const pBar = given ?? _baselinePBar(defects, sizes, blEnd);
  const values = defects.map((d, i) => sizes[i] > 0 ? d / sizes[i] : null);

  // Constant-n shortcut: scalar limits + zones work
  const allEqual = sizes.every(n => n === sizes[0]);
  if (allEqual && sizes[0] > 0) {
    const sigma = Math.sqrt(pBar * (1 - pBar) / sizes[0]);
    return {
      values,
      cl: pBar,
      ucl: pBar + 3 * sigma,
      lcl: Math.max(0, pBar - 3 * sigma),
      sigma,
      variableLimits: false,
      n: sizes.slice(),
      statistic: 'proportion',
    };
  }

  // Variable n → per-point limits (stepped chart)
  const sigmaArr = sizes.map(n => n > 0 ? Math.sqrt(pBar * (1 - pBar) / n) : 0);
  const uclArr = sigmaArr.map(s => pBar + 3 * s);
  const lclArr = sigmaArr.map(s => Math.max(0, pBar - 3 * s));
  return {
    values,
    cl: pBar,
    ucl: uclArr,
    lcl: lclArr,
    sigma: sigmaArr,
    variableLimits: true,
    n: sizes.slice(),
    statistic: 'proportion',
  };
}

/**
 * np-Chart (number defective). Constant subgroup size.
 * @param {number[]} defects
 * @param {number} n — constant subgroup size
 * @param {number} [baselineEnd]
 * @param {number|null} [given] — known fraction p (not n·p) used instead of p̄
 * @returns {AttributeChartResult}
 */
export function computeNP(defects, n, baselineEnd, given) {
  if (!Array.isArray(defects)) throw new Error('computeNP: defects must be an array');
  if (!Number.isFinite(n) || n <= 0) throw new Error('computeNP: n (constant subgroup size) must be > 0');
  const k = defects.length;
  const blEnd = baselineEnd && baselineEnd > 0 ? Math.min(baselineEnd, k) : k;

  const pBar = given ?? sum(defects.slice(0, blEnd)) / (n * blEnd);
  const cl = n * pBar;
  const sigma = Math.sqrt(n * pBar * (1 - pBar));

  return {
    values: defects.slice(),
    cl,
    ucl: cl + 3 * sigma,
    lcl: Math.max(0, cl - 3 * sigma),
    sigma,
    variableLimits: false,
    n: Array.from({ length: k }, () => n),
    statistic: 'count',
  };
}

/**
 * c-Chart (defects per unit, constant area of opportunity).
 * @param {number[]} counts — defect count per unit
 * @param {number} [baselineEnd]
 * @param {number|null} [given] — known mean c used instead of c̄
 * @returns {AttributeChartResult}
 */
export function computeC(counts, baselineEnd, given) {
  if (!Array.isArray(counts)) throw new Error('computeC: counts must be an array');
  const k = counts.length;
  const blEnd = baselineEnd && baselineEnd > 0 ? Math.min(baselineEnd, k) : k;

  const cBar = given ?? (blEnd > 0 ? sum(counts.slice(0, blEnd)) / blEnd : 0);
  const sigma = Math.sqrt(cBar);

  return {
    values: counts.slice(),
    cl: cBar,
    ucl: cBar + 3 * sigma,
    lcl: Math.max(0, cBar - 3 * sigma),
    sigma,
    variableLimits: false,
    statistic: 'count',
  };
}

/**
 * u-Chart (defects per unit, variable area of opportunity).
 * @param {number[]} counts — total defect count per subgroup
 * @param {number[]} sizes  — inspection units per subgroup (may vary; constant allowed)
 * @param {number} [baselineEnd]
 * @param {number|null} [given] — known rate u used instead of ū
 * @returns {AttributeChartResult}
 */
export function computeU(counts, sizes, baselineEnd, given) {
  if (!Array.isArray(counts) || !Array.isArray(sizes) || counts.length !== sizes.length) {
    throw new Error('computeU: counts and sizes must be equal-length arrays');
  }
  const k = counts.length;
  const blEnd = baselineEnd && baselineEnd > 0 ? Math.min(baselineEnd, k) : k;

  const uBar = given ?? (() => {
    const s = sum(sizes.slice(0, blEnd));
    return s > 0 ? sum(counts.slice(0, blEnd)) / s : 0;
  })();

  const values = counts.map((c, i) => sizes[i] > 0 ? c / sizes[i] : null);

  const allEqual = sizes.every(n => n === sizes[0]);
  if (allEqual && sizes[0] > 0) {
    const sigma = Math.sqrt(uBar / sizes[0]);
    return {
      values,
      cl: uBar,
      ucl: uBar + 3 * sigma,
      lcl: Math.max(0, uBar - 3 * sigma),
      sigma,
      variableLimits: false,
      n: sizes.slice(),
      statistic: 'rate',
    };
  }

  const sigmaArr = sizes.map(n => n > 0 ? Math.sqrt(uBar / n) : 0);
  const uclArr = sigmaArr.map(s => uBar + 3 * s);
  const lclArr = sigmaArr.map(s => Math.max(0, uBar - 3 * s));
  return {
    values,
    cl: uBar,
    ucl: uclArr,
    lcl: lclArr,
    sigma: sigmaArr,
    variableLimits: true,
    n: sizes.slice(),
    statistic: 'rate',
  };
}

// ── Stages ──

/**
 * One stage: its points `[start, end)` and its own chart result.
 * @typedef {{ start: number, end: number, result: AttributeChartResult }} StagePart
 */

/**
 * Compute a chart with stages: every stage is a chart of its own, with center
 * line and limits from its points only. A given center applies to the last
 * stage (the running process); earlier stages keep their estimate. The baseline
 * count applies only without stages.
 * @param {AttributeChartTypeDef} type
 * @param {{ defects: number[], n?: number[]|number, baselineEnd?: number|null, given?: number|null }} inputs
 * @param {number[]} stages — last point of each stage but the last (1-based), ascending, inside the series
 * @returns {{ result: any, last: AttributeChartResult, parts: StagePart[], segments: { start: number, end: number }[] }}
 *   `result` covers all points (cl, ucl, lcl, sigma as lists when there are
 *   stages), `last` is the chart of the last stage
 */
export function computeStaged(type, inputs, stages) {
  const k = inputs.defects.length;
  const bounds = [0, ...stages, k];
  const parts = bounds.slice(0, -1).map((start, i) => {
    const end = bounds[i + 1];
    return {
      start,
      end,
      result: type.compute({
        defects: inputs.defects.slice(start, end),
        n: Array.isArray(inputs.n) ? inputs.n.slice(start, end) : inputs.n,
        baselineEnd: stages.length ? undefined : inputs.baselineEnd,
        given: end === k ? inputs.given : null,
      }),
    };
  });
  const last = parts[parts.length - 1].result;
  const segments = parts.map(({ start, end }) => ({ start, end }));
  if (parts.length === 1) return { result: last, last, parts, segments };
  /** @param {'cl'|'ucl'|'lcl'|'sigma'} key @returns {number[]} */
  const perPoint = (key) => parts.flatMap(({ start, end, result }) => {
    const v = result[key];
    return Array.isArray(v) ? v : Array.from({ length: end - start }, () => v);
  });
  return {
    result: {
      ...last,
      values: parts.flatMap((p) => p.result.values),
      cl: perPoint('cl'),
      ucl: perPoint('ucl'),
      lcl: perPoint('lcl'),
      sigma: perPoint('sigma'),
      variableLimits: true,
      ...(last.n ? { n: parts.flatMap((p) => p.result.n ?? []) } : {}),
    },
    last,
    parts,
    segments,
  };
}

/**
 * Evaluate the rules in every stage on its own: against its own limits, and no
 * pattern runs across a boundary.
 * @param {StagePart[]} parts
 * @param {number[]} enabledRules
 * @returns {{ index: number, ruleId: number }[]} indices over all points
 */
export function evaluateStagedRules(parts, enabledRules) {
  return parts.flatMap(({ start, result: r }) => evaluateAttributeRules(r.values, r.cl, r.ucl, r.lcl, r.sigma, enabledRules)
    .map((v) => ({ ...v, index: v.index + start })));
}

// ── Attribute-Chart Nelson Rules ──
//
// Attribute charts traditionally rely on Rule 1 (point beyond limits) plus a
// reduced set of pattern rules. Rules involving zones (5–8) require a
// constant sigma to be meaningful. We expose 1, 2, 3 as the standard set;
// 5–8 are evaluated only for constant-σ charts (np, c, and constant-n p/u).

/**
 * Reduced set of Nelson rules applicable to attribute charts.
 * Rule 4 (alternating) is excluded — discrete counts produce frequent ties.
 * Texts live in i18n under `common.nelsonAttr.<id>`.
 */
export const ATTRIBUTE_NELSON_RULES = [
  { id: 1 }, { id: 2 }, { id: 3 }, { id: 5 }, { id: 6 },
];

/** Default enabled rules for attribute charts: test 1 only, as in Minitab (E-005). */
export const ATTR_DEFAULT_ENABLED_RULES = [1];

/**
 * Evaluate attribute-chart Nelson rules. Supports per-point limits.
 * @param {(number|null)[]} values
 * @param {number} cl
 * @param {number|number[]} ucl
 * @param {number|number[]} lcl
 * @param {number|number[]} sigma
 * @param {number[]} enabledRules
 * @returns {{ index: number, ruleId: number }[]}
 */
export function evaluateAttributeRules(values, cl, ucl, lcl, sigma, enabledRules) {
  const violations = [];
  const n = values.length;
  const enabled = new Set(enabledRules);

  const uclAt = (i) => Array.isArray(ucl) ? ucl[i] : ucl;
  const lclAt = (i) => Array.isArray(lcl) ? lcl[i] : lcl;
  const variableSigma = Array.isArray(sigma);

  // Rule 1: Beyond limits
  if (enabled.has(1)) {
    for (let i = 0; i < n; i++) {
      if (values[i] == null) continue;
      if (values[i] > uclAt(i) || values[i] < lclAt(i)) {
        violations.push({ index: i, ruleId: 1 });
      }
    }
  }

  // Rules 2 and 3 everywhere; the zone rules 5 and 6 need a constant sigma.
  const zones = !variableSigma && sigma > 0;
  const patterns = [2, 3, 5, 6].filter((id) => enabled.has(id) && (id < 5 || zones));
  return [...violations, ...evaluatePatternRules(values, cl, zones ? sigma : 1, patterns)];
}

// ── Unified Dispatcher (Algorithm Lab / Fixture Replay) ──

/**
 * Unified dispatcher for attribute control charts. Returns a flat result
 * shape so JSON fixtures can pin keys like "p.cl", "p.ucl_mean", "violationCount".
 *
 * Modes:
 *   "p"  | "np" | "c" | "u"  → flat {"<id>.cl","<id>.ucl_mean","<id>.lcl_mean","<id>.sigma_mean"}
 *                              (mean is over all points; for constant-n charts that
 *                              equals the scalar limit)
 *   "nelson"                  → {violationCount, rulesTriggered, violationIndices}
 *
 * @param {Object} inputs
 * @param {"p"|"np"|"c"|"u"|"nelson"} inputs.mode
 * @param {number[]} [inputs.defects]
 * @param {number[]|number} [inputs.n] — array (p, u) or scalar (np)
 * @param {number} [inputs.baselineEnd]
 * @param {number[]} [inputs.values]   — for nelson
 * @param {number} [inputs.cl]         — for nelson
 * @param {number|number[]} [inputs.ucl] — for nelson
 * @param {number|number[]} [inputs.lcl] — for nelson
 * @param {number|number[]} [inputs.sigma] — for nelson
 * @param {number[]} [inputs.enabledRules] — for nelson
 * @returns {Object} flat result
 */
export function analyze(inputs) {
  if (!inputs || typeof inputs.mode !== 'string') {
    throw new Error('analyze: inputs.mode (string) is required');
  }
  const mode = inputs.mode;

  if (mode === 'p' || mode === 'np' || mode === 'c' || mode === 'u') {
    let r;
    if (mode === 'p') {
      r = computeP(inputs.defects || [], inputs.n || [], inputs.baselineEnd);
    } else if (mode === 'np') {
      r = computeNP(inputs.defects || [], inputs.n, inputs.baselineEnd);
    } else if (mode === 'c') {
      r = computeC(inputs.defects || [], inputs.baselineEnd);
    } else {
      r = computeU(inputs.defects || [], inputs.n || [], inputs.baselineEnd);
    }
    const meanArr = (a) => Array.isArray(a) ? (a.length ? sum(a) / a.length : 0) : a;
    return {
      [`${mode}.cl`]:        r.cl,
      [`${mode}.ucl_mean`]:  meanArr(r.ucl),
      [`${mode}.lcl_mean`]:  meanArr(r.lcl),
      [`${mode}.sigma_mean`]: meanArr(r.sigma),
      [`${mode}.variableLimits`]: r.variableLimits,
    };
  }

  if (mode === 'nelson') {
    const violations = evaluateAttributeRules(
      inputs.values || [],
      inputs.cl,
      inputs.ucl,
      inputs.lcl,
      inputs.sigma,
      inputs.enabledRules || ATTR_DEFAULT_ENABLED_RULES,
    );
    const triggered = [...new Set(violations.map(v => v.ruleId))].sort((a, b) => a - b);
    const indices = [...new Set(violations.map(v => v.index))].sort((a, b) => a - b);
    return {
      violationCount: violations.length,
      rulesTriggered: triggered,
      violationIndices: indices,
    };
  }

  throw new Error(`analyze: unknown mode '${mode}'`);
}