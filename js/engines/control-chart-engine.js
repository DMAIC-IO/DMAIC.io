/**
 * D.Mike — Control Chart Engine (control-chart-engine.js)
 *
 * Pure SPC algorithms for control charts: I-MR, X̄-R, X̄-S.
 * Includes Nelson Rules evaluation and process capability (Cpk/Cp).
 * No DOM, no state — all functions are stateless and testable.
 */

// ── SPC Constants (indexed by subgroup size n, 0 & 1 unused) ──

export const SPC_CONSTANTS = {
  d2: [0,0,1.128,1.693,2.059,2.326,2.534,2.704,2.847,2.970,3.078,3.173,3.258,3.336,3.407,3.472,3.532,3.588,3.640,3.689,3.735,3.778,3.819,3.858,3.895,3.931],
  d3: [0,0,0.853,0.888,0.880,0.864,0.848,0.833,0.820,0.808,0.797,0.787,0.778,0.770,0.763,0.756,0.750,0.744,0.739,0.734,0.729,0.724,0.720,0.716,0.712,0.708],
  D3: [0,0,0,0,0,0,0,0.076,0.136,0.184,0.223,0.256,0.284,0.308,0.329,0.348,0.364,0.379,0.392,0.404,0.414,0.425,0.434,0.443,0.452,0.459],
  D4: [0,0,3.267,2.574,2.282,2.114,2.004,1.924,1.864,1.816,1.777,1.744,1.717,1.692,1.671,1.652,1.636,1.621,1.608,1.596,1.586,1.575,1.566,1.557,1.548,1.541],
  A2: [0,0,1.880,1.023,0.729,0.577,0.483,0.419,0.373,0.337,0.308,0.285,0.266,0.249,0.235,0.223,0.212,0.203,0.194,0.187,0.180,0.173,0.167,0.162,0.157,0.153],
  A3: [0,0,2.659,1.954,1.628,1.427,1.287,1.182,1.099,1.032,0.975,0.927,0.886,0.850,0.817,0.789,0.763,0.739,0.718,0.698,0.680,0.663,0.647,0.633,0.619,0.606],
  c4: [0,0,0.7979,0.8862,0.9213,0.9400,0.9515,0.9594,0.9650,0.9693,0.9727,0.9754,0.9776,0.9794,0.9810,0.9823,0.9835,0.9845,0.9854,0.9862,0.9869,0.9876,0.9882,0.9887,0.9892,0.9896],
  B3: [0,0,0,0,0,0,0.030,0.118,0.185,0.239,0.284,0.321,0.354,0.382,0.406,0.428,0.448,0.466,0.482,0.497,0.510,0.523,0.534,0.545,0.555,0.565],
  B4: [0,0,3.267,2.568,2.266,2.089,1.970,1.882,1.815,1.761,1.716,1.679,1.646,1.618,1.594,1.572,1.552,1.534,1.518,1.503,1.490,1.477,1.466,1.455,1.445,1.435],
};

// ── Nelson Rules Definition ──

/**
 * The eight Nelson rules (ids only). Their short and long texts live in the
 * i18n keys `common.nelson.<id>.short|desc`, not in the engine.
 */
export const NELSON_RULES = [1, 2, 3, 4, 5, 6, 7, 8].map((id) => ({ id }));

/**
 * Default enabled rules: test 1 only, as in Minitab. Every extra test raises
 * the false-alarm rate — 25 in-control points trip at least one test in
 * 6.7 % of runs with test 1 and in 23.7 % with tests 1–6 (Melzer 2019
 * review, E-005). The other tests stay one click away.
 */
export const DEFAULT_ENABLED_RULES = [1];

/**
 * Tests allowed on the dispersion chart (MR, R, S). As in Minitab, the zone
 * tests 5–8 are skipped there: the statistic is skewed, so zones built from
 * (UCL − CL)/3 have no defined false-alarm rate.
 */
export const SECONDARY_CHART_RULES = [1, 2, 3, 4];

/**
 * Restrict enabled rule ids to those allowed on the MR/R/S chart.
 * @param {number[]} enabledRules
 * @returns {number[]} enabled ids within SECONDARY_CHART_RULES, order kept
 */
export function secondaryChartRules(enabledRules) {
  return enabledRules.filter(id => SECONDARY_CHART_RULES.includes(id));
}

// ── Chart Type Definitions ──

/**
 * @typedef {Object} SubchartResult
 * @property {(number|null)[]} values
 * @property {number} cl
 * @property {number} ucl
 * @property {number} lcl
 * @property {number} sigma
 */

/**
 * @typedef {Object} ComputeResult
 * @property {Object<string, SubchartResult>} subcharts
 * @property {number[]} labels
 */

/**
 * @typedef {Object} ChartTypeDef
 * @property {string} id
 * @property {{ id: string, yLabel: { de: string, en: string } }[]} subcharts
 * @property {number} minSubgroupSize
 * @property {number} maxSubgroupSize
 * @property {function(number[], number, number): ComputeResult} compute
 */

/** @type {ChartTypeDef[]} */
export const CHART_TYPES = [
  {
    id: 'i-mr',
    subcharts: [
      { id: 'i', yLabel: { de: 'Einzelwert', en: 'Individual Value' } },
      { id: 'mr', yLabel: { de: 'Gleitende Spannweite', en: 'Moving Range' } },
    ],
    minSubgroupSize: 1,
    maxSubgroupSize: 1,
    compute: computeIMR,
  },
  {
    id: 'xbar-r',
    subcharts: [
      { id: 'xbar', yLabel: { de: 'X̄', en: 'X̄' } },
      { id: 'r', yLabel: { de: 'Spannweite R', en: 'Range R' } },
    ],
    minSubgroupSize: 2,
    maxSubgroupSize: 10,
    compute: computeXbarR,
  },
  {
    id: 'xbar-s',
    subcharts: [
      { id: 'xbar', yLabel: { de: 'X̄', en: 'X̄' } },
      { id: 's', yLabel: { de: 'Standardabw. S', en: 'Std Dev S' } },
    ],
    minSubgroupSize: 2,
    maxSubgroupSize: 25,
    compute: computeXbarS,
  },
];

/**
 * Get chart type definition by id.
 * @param {string} id
 * @returns {ChartTypeDef|undefined}
 */
export function getChartType(id) {
  return CHART_TYPES.find(ct => ct.id === id);
}

// ── Stage Helpers ──

/**
 * Normalize a stages spec into an array of {start, end} segments covering [0, N).
 * Stage end indices are 1-based exclusive (i.e. the index after the last point
 * of the stage). The final stage end is implicitly N.
 *
 * @param {number} N — total point count
 * @param {number[]|undefined} stages — stage end indices (sorted/dedup'd internally)
 * @returns {{start:number,end:number}[]}
 */
function _normalizeStages(N, stages) {
  if (!Array.isArray(stages) || stages.length === 0) return [{ start: 0, end: N }];
  const ends = [...new Set(stages.map(e => Math.max(1, Math.min(N, Math.floor(e)))))]
    .sort((a, b) => a - b);
  if (ends[ends.length - 1] !== N) ends.push(N);
  const out = [];
  let prev = 0;
  for (const e of ends) {
    if (e > prev) out.push({ start: prev, end: e });
    prev = e;
  }
  return out;
}

/** Build a per-point array by broadcasting per-stage scalars. */
function _broadcastStages(segments, N, perStage) {
  const arr = new Array(N);
  segments.forEach((seg, idx) => {
    for (let i = seg.start; i < seg.end; i++) arr[i] = perStage[idx];
  });
  return arr;
}

// ── Compute Functions ──

/**
 * I-MR (Individual & Moving Range) chart computation.
 *
 * Single-stage mode (default, backward-compatible): pass `baselineEnd` to
 * carve out the baseline; result has scalar cl/ucl/lcl/sigma.
 *
 * Multi-stage mode: pass `stages` (e.g. [12, 25]) → each segment gets its own
 * limits computed from its own data. Result has per-point arrays for cl/ucl/
 * lcl/sigma so the chart renders stepped limits.
 *
 * @param {number[]} values
 * @param {number} _n — ignored (always 1)
 * @param {number} [baselineEnd] — index after last baseline point (single-stage only)
 * @param {number[]} [stages] — stage end indices (multi-stage)
 * @param {number[]} [excludedIndices] — raw-value indices to exclude from baseline aggregation
 *                                        (single-stage only — multi-stage exclusion not yet supported)
 * @returns {ComputeResult}
 */
export function computeIMR(values, _n, baselineEnd, stages, excludedIndices) {
  const N = values.length;
  const mrAll = [null];
  for (let i = 1; i < N; i++) mrAll.push(Math.abs(values[i] - values[i - 1]));

  const segments = (Array.isArray(stages) && stages.length > 0)
    ? _normalizeStages(N, stages)
    : null;

  // Single-stage / baselineEnd path — preserves the existing scalar output shape.
  if (!segments || segments.length <= 1) {
    const blEnd = baselineEnd || N;
    const excluded = Array.isArray(excludedIndices) ? new Set(excludedIndices) : new Set();
    // Baseline mean — skip excluded indices
    const baselinePts = [];
    for (let i = 0; i < blEnd; i++) if (!excluded.has(i)) baselinePts.push(values[i]);
    // Moving ranges — skip MR_i if either i or i-1 is excluded
    const mrBaseline = [];
    for (let i = 1; i < blEnd; i++) {
      if (excluded.has(i) || excluded.has(i - 1)) continue;
      mrBaseline.push(Math.abs(values[i] - values[i - 1]));
    }
    const mrBar = mrBaseline.length ? mrBaseline.reduce((a, b) => a + b, 0) / mrBaseline.length : 0;
    const xBar  = baselinePts.length ? baselinePts.reduce((a, b) => a + b, 0) / baselinePts.length : 0;

    const d2 = SPC_CONSTANTS.d2[2];
    const D4 = SPC_CONSTANTS.D4[2];
    const D3 = SPC_CONSTANTS.D3[2];
    const sigmaI = mrBar / d2;

    return {
      subcharts: {
        i:  { values, cl: xBar, ucl: xBar + 3 * sigmaI, lcl: xBar - 3 * sigmaI, sigma: sigmaI },
        mr: { values: mrAll, cl: mrBar, ucl: D4 * mrBar, lcl: D3 * mrBar, sigma: (D4 * mrBar - mrBar) / 3 },
      },
      labels: values.map((_, i) => i + 1),
    };
  }

  // Multi-stage path — per-stage stats, broadcast to per-point arrays.
  const d2 = SPC_CONSTANTS.d2[2];
  const D4 = SPC_CONSTANTS.D4[2];
  const D3 = SPC_CONSTANTS.D3[2];

  // A moving range across a stage boundary mixes two processes — not plotted.
  for (const seg of segments) if (seg.start > 0) mrAll[seg.start] = null;

  const xBarsPerStage  = [];
  const mrBarsPerStage = [];
  const sigmaIPerStage = [];
  for (const seg of segments) {
    const slice = values.slice(seg.start, seg.end);
    const xBar = slice.reduce((a, b) => a + b, 0) / slice.length;
    // Moving ranges *within* the stage (the cross-stage MR is already null)
    const mrSlice = mrAll.slice(seg.start + 1, seg.end).filter(v => v !== null);
    const mrBar = mrSlice.length ? mrSlice.reduce((a, b) => a + b, 0) / mrSlice.length : 0;
    xBarsPerStage.push(xBar);
    mrBarsPerStage.push(mrBar);
    sigmaIPerStage.push(mrBar / d2);
  }

  const i_cl    = _broadcastStages(segments, N, xBarsPerStage);
  const i_sigma = _broadcastStages(segments, N, sigmaIPerStage);
  const i_ucl   = i_cl.map((m, k) => m + 3 * i_sigma[k]);
  const i_lcl   = i_cl.map((m, k) => m - 3 * i_sigma[k]);

  const mr_cl    = _broadcastStages(segments, N, mrBarsPerStage);
  const mr_ucl   = mr_cl.map(m => D4 * m);
  const mr_lcl   = mr_cl.map(m => D3 * m);
  const mr_sigma = mr_cl.map(m => (D4 * m - m) / 3);

  return {
    subcharts: {
      i:  { values, cl: i_cl, ucl: i_ucl, lcl: i_lcl, sigma: i_sigma },
      mr: { values: mrAll, cl: mr_cl, ucl: mr_ucl, lcl: mr_lcl, sigma: mr_sigma },
    },
    labels: values.map((_, i) => i + 1),
    segments,
  };
}

/**
 * X̄-R (Subgroup Mean & Range) chart computation.
 *
 * Single-stage / multi-stage modes — see {@link computeIMR} for semantics.
 * Stage end indices are interpreted in raw-value space and converted to
 * subgroup space via ceil(end/n).
 *
 * @param {number[]} values
 * @param {number} n — subgroup size
 * @param {number} [baselineEnd]
 * @param {number[]} [stages]
 * @param {number[]} [excludedIndices] — raw indices to exclude (any raw index in a subgroup excludes the whole subgroup)
 * @returns {ComputeResult}
 */
export function computeXbarR(values, n, baselineEnd, stages, excludedIndices) {
  const subgroups = [];
  for (let i = 0; i + n <= values.length; i += n) {
    subgroups.push(values.slice(i, i + n));
  }
  const K = subgroups.length;
  const means  = subgroups.map(sg => sg.reduce((a, b) => a + b, 0) / sg.length);
  const ranges = subgroups.map(sg => Math.max(...sg) - Math.min(...sg));

  const A2 = SPC_CONSTANTS.A2[n];
  const D3 = SPC_CONSTANTS.D3[n];
  const D4 = SPC_CONSTANTS.D4[n];
  const d2 = SPC_CONSTANTS.d2[n];

  // Single-stage path
  const segmentsRaw = (Array.isArray(stages) && stages.length > 0)
    ? _normalizeStages(values.length, stages)
    : null;

  if (!segmentsRaw || segmentsRaw.length <= 1) {
    const blEnd = baselineEnd ? Math.ceil(baselineEnd / n) : K;
    const excluded = Array.isArray(excludedIndices) ? new Set(excludedIndices) : new Set();
    const isSubgroupExcluded = (k) => {
      for (let r = k * n; r < (k + 1) * n; r++) if (excluded.has(r)) return true;
      return false;
    };
    const blMeans  = [];
    const blRanges = [];
    for (let k = 0; k < blEnd; k++) {
      if (isSubgroupExcluded(k)) continue;
      blMeans.push(means[k]);
      blRanges.push(ranges[k]);
    }
    const xBarBar = blMeans.length ? blMeans.reduce((a, b) => a + b, 0) / blMeans.length : 0;
    const rBar    = blRanges.length ? blRanges.reduce((a, b) => a + b, 0) / blRanges.length : 0;
    const sigmaXbar = rBar / (d2 * Math.sqrt(n));

    return {
      subcharts: {
        xbar: { values: means,  cl: xBarBar, ucl: xBarBar + A2 * rBar, lcl: xBarBar - A2 * rBar, sigma: sigmaXbar },
        r:    { values: ranges, cl: rBar,    ucl: D4 * rBar,           lcl: D3 * rBar,           sigma: (D4 * rBar - rBar) / 3 },
      },
      labels: subgroups.map((_, i) => i + 1),
    };
  }

  // Multi-stage path — convert raw indices to subgroup indices
  const segments = segmentsRaw
    .map(seg => ({ start: Math.ceil(seg.start / n), end: Math.ceil(seg.end / n) }))
    .filter(seg => seg.end > seg.start);

  const xBarBars = segments.map(seg => {
    const sl = means.slice(seg.start, seg.end);
    return sl.reduce((a, b) => a + b, 0) / sl.length;
  });
  const rBars = segments.map(seg => {
    const sl = ranges.slice(seg.start, seg.end);
    return sl.reduce((a, b) => a + b, 0) / sl.length;
  });

  const xbar_cl    = _broadcastStages(segments, K, xBarBars);
  const r_cl       = _broadcastStages(segments, K, rBars);
  const xbar_sigma = r_cl.map(rb => rb / (d2 * Math.sqrt(n)));
  const xbar_ucl   = xbar_cl.map((m, i) => m + A2 * r_cl[i]);
  const xbar_lcl   = xbar_cl.map((m, i) => m - A2 * r_cl[i]);
  const r_ucl      = r_cl.map(rb => D4 * rb);
  const r_lcl      = r_cl.map(rb => D3 * rb);
  const r_sigma    = r_cl.map(rb => (D4 * rb - rb) / 3);

  return {
    subcharts: {
      xbar: { values: means,  cl: xbar_cl, ucl: xbar_ucl, lcl: xbar_lcl, sigma: xbar_sigma },
      r:    { values: ranges, cl: r_cl,    ucl: r_ucl,    lcl: r_lcl,    sigma: r_sigma },
    },
    labels: subgroups.map((_, i) => i + 1),
    segments,
  };
}

/**
 * X̄-S (Subgroup Mean & Std Dev) chart computation.
 *
 * Single-stage / multi-stage modes — see {@link computeIMR} for semantics.
 *
 * @param {number[]} values
 * @param {number} n — subgroup size
 * @param {number} [baselineEnd]
 * @param {number[]} [stages]
 * @param {number[]} [excludedIndices]
 * @returns {ComputeResult}
 */
export function computeXbarS(values, n, baselineEnd, stages, excludedIndices) {
  const subgroups = [];
  for (let i = 0; i + n <= values.length; i += n) {
    subgroups.push(values.slice(i, i + n));
  }
  const K = subgroups.length;
  const means = subgroups.map(sg => sg.reduce((a, b) => a + b, 0) / sg.length);
  const stddevs = subgroups.map(sg => {
    const m = sg.reduce((a, b) => a + b, 0) / sg.length;
    return Math.sqrt(sg.reduce((a, v) => a + (v - m) ** 2, 0) / (sg.length - 1));
  });

  const A3 = SPC_CONSTANTS.A3[n];
  const B3 = SPC_CONSTANTS.B3[n];
  const B4 = SPC_CONSTANTS.B4[n];
  const c4 = SPC_CONSTANTS.c4[n];

  const segmentsRaw = (Array.isArray(stages) && stages.length > 0)
    ? _normalizeStages(values.length, stages)
    : null;

  if (!segmentsRaw || segmentsRaw.length <= 1) {
    const blEnd = baselineEnd ? Math.ceil(baselineEnd / n) : K;
    const excluded = Array.isArray(excludedIndices) ? new Set(excludedIndices) : new Set();
    const isSubgroupExcluded = (k) => {
      for (let r = k * n; r < (k + 1) * n; r++) if (excluded.has(r)) return true;
      return false;
    };
    const blMeans = [];
    const blStds  = [];
    for (let k = 0; k < blEnd; k++) {
      if (isSubgroupExcluded(k)) continue;
      blMeans.push(means[k]);
      blStds.push(stddevs[k]);
    }
    const xBarBar = blMeans.length ? blMeans.reduce((a, b) => a + b, 0) / blMeans.length : 0;
    const sBar    = blStds.length  ? blStds.reduce((a, b) => a + b, 0) / blStds.length    : 0;
    const sigmaXbar = sBar / (c4 * Math.sqrt(n));

    return {
      subcharts: {
        xbar: { values: means,   cl: xBarBar, ucl: xBarBar + A3 * sBar, lcl: xBarBar - A3 * sBar, sigma: sigmaXbar },
        s:    { values: stddevs, cl: sBar,    ucl: B4 * sBar,           lcl: B3 * sBar,           sigma: (B4 * sBar - sBar) / 3 },
      },
      labels: subgroups.map((_, i) => i + 1),
    };
  }

  const segments = segmentsRaw
    .map(seg => ({ start: Math.ceil(seg.start / n), end: Math.ceil(seg.end / n) }))
    .filter(seg => seg.end > seg.start);

  const xBarBars = segments.map(seg => {
    const sl = means.slice(seg.start, seg.end);
    return sl.reduce((a, b) => a + b, 0) / sl.length;
  });
  const sBars = segments.map(seg => {
    const sl = stddevs.slice(seg.start, seg.end);
    return sl.reduce((a, b) => a + b, 0) / sl.length;
  });

  const xbar_cl    = _broadcastStages(segments, K, xBarBars);
  const s_cl       = _broadcastStages(segments, K, sBars);
  const xbar_sigma = s_cl.map(sb => sb / (c4 * Math.sqrt(n)));
  const xbar_ucl   = xbar_cl.map((m, i) => m + A3 * s_cl[i]);
  const xbar_lcl   = xbar_cl.map((m, i) => m - A3 * s_cl[i]);
  const s_ucl      = s_cl.map(sb => B4 * sb);
  const s_lcl      = s_cl.map(sb => B3 * sb);
  const s_sigma    = s_cl.map(sb => (B4 * sb - sb) / 3);

  return {
    subcharts: {
      xbar: { values: means,   cl: xbar_cl, ucl: xbar_ucl, lcl: xbar_lcl, sigma: xbar_sigma },
      s:    { values: stddevs, cl: s_cl,    ucl: s_ucl,    lcl: s_lcl,    sigma: s_sigma },
    },
    labels: subgroups.map((_, i) => i + 1),
    segments,
  };
}

// ── Given parameters ──

/**
 * Replace the estimated process mean and/or σ of a computed chart by known
 * values ("standard given"). With stages only the last one changes: it is the
 * running process, earlier stages keep their estimates. A given mean alone
 * shifts the limits of the first subchart; a given σ sets their width and all
 * limits of the dispersion subchart, with the tabled constants.
 * @param {string} chartTypeId — 'i-mr' | 'xbar-r' | 'xbar-s'
 * @param {ComputeResult} raw — result of the compute function; not changed
 * @param {number} n — subgroup size
 * @param {{ mean: number|null, sigma: number|null }} given — σ of the individual values
 * @returns {ComputeResult}
 */
export function applyGiven(chartTypeId, raw, n, { mean, sigma }) {
  if (mean === null && sigma === null) return raw;
  const type = getChartType(chartTypeId);
  const [first, second] = type.subcharts.map((s) => s.id);
  const start = raw.segments?.at(-1)?.start ?? 0;
  const lastOf = (v) => (Array.isArray(v) ? v[v.length - 1] : v);
  const put = (sc, limits) => {
    const out = { ...sc };
    for (const [key, x] of Object.entries(limits)) {
      out[key] = Array.isArray(sc[key]) ? sc[key].map((old, i) => (i >= start ? x : old)) : x;
    }
    return out;
  };
  const p = raw.subcharts[first];
  const cl = mean ?? lastOf(p.cl);
  const sigmaPoint = sigma === null ? lastOf(p.sigma) : sigma / Math.sqrt(type.maxSubgroupSize === 1 ? 1 : n);
  const width = sigma === null ? lastOf(p.ucl) - lastOf(p.cl) : 3 * sigmaPoint;
  const subcharts = { ...raw.subcharts, [first]: put(p, { cl, ucl: cl + width, lcl: cl - width, sigma: sigmaPoint }) };
  if (sigma !== null) {
    const size = type.maxSubgroupSize === 1 ? 2 : n; // a moving range spans two values
    const K = SPC_CONSTANTS;
    const [center, upper, lower] = second === 's' ? [K.c4, K.B4, K.B3] : [K.d2, K.D4, K.D3];
    const mid = center[size] * sigma;
    const ucl = upper[size] * mid;
    subcharts[second] = put(raw.subcharts[second], { cl: mid, ucl, lcl: lower[size] * mid, sigma: (ucl - mid) / 3 });
  }
  return { ...raw, subcharts };
}

// ── Nelson Rules Engine ──

/**
 * @typedef {Object} Violation
 * @property {number} index — data point index
 * @property {number} ruleId — Nelson Rule id (1–8)
 */

/**
 * Evaluate Nelson Rules against a series of values.
 *
 * Staged charts pass per-point `cl`/`sigma` arrays: every stage is then judged
 * by its own scalar limits, run counters restart at each stage boundary, and
 * the returned indices keep their position in the whole series. The stage
 * segments come from `segments` (as returned by the compute functions) or,
 * when omitted, from the points where `cl` or `sigma` changes.
 *
 * @param {(number|null)[]} values
 * @param {number|number[]} cl — center line (scalar, or one per point)
 * @param {number|number[]} sigma — estimated sigma (scalar, or one per point)
 * @param {number[]} enabledRules — array of rule ids to check
 * @param {{start:number,end:number}[]} [segments] — stage segments of a staged chart
 * @param {'last'|'run'} [mark='last'] — points that complete a pattern, or all its points
 * @returns {Violation[]}
 */
export function evaluateNelsonRules(values, cl, sigma, enabledRules, segments, mark = 'last') {
  if (!Array.isArray(cl) && !Array.isArray(sigma)) {
    return _evaluateNelsonRulesScalar(values, cl, sigma, enabledRules, mark);
  }
  const at = (v, i) => (Array.isArray(v) ? v[i] : v);
  const segs = segments || _segmentsFromLimits(values.length, cl, sigma);
  const out = [];
  for (const seg of segs) {
    const part = _evaluateNelsonRulesScalar(
      values.slice(seg.start, seg.end), at(cl, seg.start), at(sigma, seg.start), enabledRules, mark,
    );
    for (const v of part) out.push({ index: v.index + seg.start, ruleId: v.ruleId });
  }
  return out;
}

/** Split [0, N) wherever the per-point cl or sigma changes. */
function _segmentsFromLimits(N, cl, sigma) {
  const at = (v, i) => (Array.isArray(v) ? v[i] : v);
  const segs = [];
  let start = 0;
  for (let i = 1; i <= N; i++) {
    if (i === N || at(cl, i) !== at(cl, start) || at(sigma, i) !== at(sigma, start)) {
      segs.push({ start, end: i });
      start = i;
    }
  }
  return segs;
}

function _evaluateNelsonRulesScalar(values, cl, sigma, enabledRules, mark) {
  if (sigma === 0) return [];
  const enabled = new Set(enabledRules);
  const violations = [];
  // Rule 1: Beyond 3σ
  if (enabled.has(1)) {
    values.forEach((v, i) => {
      if (v !== null && Math.abs(v - cl) / sigma > 3) violations.push({ index: i, ruleId: 1 });
    });
  }
  return [...violations, ...evaluatePatternRules(values, cl, sigma, enabledRules, mark)];
}

/**
 * The pattern rules 2–8 for one series with fixed limits.
 *
 * Checked against Minitab 22.5.1 (2026-12-23): rules 3 and 4 count steps
 * between points, so 6 rises need 7 points and 14 alternations need 15.
 * `mark: 'last'` returns the points at which a pattern is complete, as Minitab
 * does; `mark: 'run'` returns every point of the pattern (rules 5 and 6: every
 * point beyond the zone).
 *
 * @param {(number|null|undefined)[]} values
 * @param {number} cl
 * @param {number} sigma — > 0 for the zone rules 5–8; rules 2–4 ignore it
 * @param {number[]} enabledRules
 * @param {'last'|'run'} [mark='last']
 * @returns {Violation[]} without duplicates, by rule and then by index
 */
export function evaluatePatternRules(values, cl, sigma, enabledRules, mark = 'last') {
  const enabled = new Set(enabledRules);
  const n = values.length;
  /** @type {Map<number, Set<number>>} */
  const hits = new Map();
  const flag = (ruleId, points) => {
    if (!hits.has(ruleId)) hits.set(ruleId, new Set());
    for (const j of mark === 'run' ? points : points.slice(-1)) hits.get(ruleId).add(j);
  };
  const span = (from, to) => Array.from({ length: to - from + 1 }, (_, k) => from + k);
  const missing = (i) => values[i] === null || values[i] === undefined;

  /** Signals wherever `need` points in a row satisfy `state` with the same non-zero result. */
  const inARow = (ruleId, need, state) => {
    if (!enabled.has(ruleId)) return;
    let count = 0, prev = 0;
    for (let i = 0; i < n; i++) {
      const s = missing(i) ? 0 : state(values[i]);
      count = s === 0 ? 0 : s === prev ? count + 1 : 1;
      prev = s;
      if (count >= need) flag(ruleId, span(i - need + 1, i));
    }
  };

  /** Signals wherever `need` steps in a row continue the pattern (need + 1 points). */
  const steps = (ruleId, need, continues) => {
    if (!enabled.has(ruleId)) return;
    let count = 0, prev = 0;
    for (let i = 1; i < n; i++) {
      const dir = missing(i) || missing(i - 1) ? 0 : Math.sign(values[i] - values[i - 1]);
      count = dir === 0 ? 0 : continues(prev, dir) ? count + 1 : 1;
      prev = dir;
      if (count >= need) flag(ruleId, span(i - need, i));
    }
  };

  /** Signals at a point beyond `k`σ when `need` of the last `size` points are beyond it on the same side. */
  const zoneShare = (ruleId, need, size, k) => {
    if (!enabled.has(ruleId)) return;
    for (const dir of [1, -1]) {
      const beyond = (i) => dir * (values[i] - cl) > k * sigma;
      for (let i = 0; i < n; i++) {
        if (missing(i) || !beyond(i)) continue;
        const points = [];
        for (let j = i; j >= 0 && j > i - size && !missing(j); j--) if (beyond(j)) points.unshift(j);
        if (points.length >= need) flag(ruleId, points);
      }
    }
  };

  inARow(2, 9, (v) => Math.sign(v - cl));
  steps(3, 6, (prev, dir) => dir === prev);
  steps(4, 14, (prev, dir) => dir === -prev);
  zoneShare(5, 2, 3, 2);
  zoneShare(6, 4, 5, 1);
  inARow(7, 15, (v) => (Math.abs(v - cl) / sigma <= 1 ? 1 : 0));
  inARow(8, 8, (v) => (Math.abs(v - cl) / sigma > 1 ? 1 : 0));

  return [...hits].sort((a, b) => a[0] - b[0])
    .flatMap(([ruleId, set]) => [...set].sort((a, b) => a - b).map((index) => ({ index, ruleId })));
}

// ── Cpk Calculator ──

/**
 * @typedef {Object} CapabilityResult
 * @property {number} [cp]
 * @property {number} [cpu]
 * @property {number} [cpl]
 * @property {number} cpk
 */

/**
 * Compute process capability indices.
 * @param {number[]} values — non-null data points
 * @param {number} cl — center line (process mean)
 * @param {number} sigma — estimated process sigma
 * @param {number|null} usl — upper spec limit
 * @param {number|null} lsl — lower spec limit
 * @returns {CapabilityResult|null}
 */
export function computeCapability(values, cl, sigma, usl, lsl) {
  if (sigma === 0) return null;
  const hasUSL = usl !== null && usl !== undefined && !isNaN(usl);
  const hasLSL = lsl !== null && lsl !== undefined && !isNaN(lsl);
  if (!hasUSL && !hasLSL) return null;

  const result = {};
  if (hasUSL && hasLSL) {
    result.cp = (usl - lsl) / (6 * sigma);
    result.cpu = (usl - cl) / (3 * sigma);
    result.cpl = (cl - lsl) / (3 * sigma);
    result.cpk = Math.min(result.cpu, result.cpl);
  } else if (hasUSL) {
    result.cpu = (usl - cl) / (3 * sigma);
    result.cpk = result.cpu;
  } else {
    result.cpl = (cl - lsl) / (3 * sigma);
    result.cpk = result.cpl;
  }
  return result;
}

/**
 * σ of individual values for Cp/Cpk, derived from the primary subchart's σ.
 * X̄ charts carry σ_x̄ = σ/√n (R̄/(d2·√n) or S̄/(c4·√n)) for their limits;
 * capability compares the spread of individuals with the tolerance, so the
 * subgroup-mean σ is scaled back by √n. The I chart's σ (MR̄/d2) is used as is.
 * @param {string} chartTypeId — 'i-mr' | 'xbar-r' | 'xbar-s'
 * @param {number|number[]} sigma — primary subchart σ (per-point array when staged)
 * @param {number} n — subgroup size
 * @returns {number|number[]}
 */
export function capabilitySigma(chartTypeId, sigma, n) {
  if (chartTypeId !== 'xbar-r' && chartTypeId !== 'xbar-s') return sigma;
  const f = Math.sqrt(n);
  return Array.isArray(sigma) ? sigma.map(s => s * f) : sigma * f;
}

// ── Unified Dispatcher for Algorithm Lab / Fixture Replay ──

/**
 * Unified control-chart dispatcher. Mirrors the Python fixture generator 1:1
 * and returns a flat result object so fixtures (expected keys like "i.cl",
 * "xbar.ucl", "violationCount", "cpk") roundtrip without transformation.
 *
 * Dispatches on `inputs.mode`:
 *   - "i-mr"      → I-MR chart → flat {"i.cl","i.ucl","i.lcl","i.sigma","mr.cl","mr.ucl","mr.lcl","mr.sigma"}
 *   - "xbar-r"    → X̄-R chart → flat {"xbar.*","r.*"}
 *   - "xbar-s"    → X̄-S chart → flat {"xbar.*","s.*"}
 *   - "nelson"    → {violationCount, rulesTriggered, violationIndices}
 *   - "capability"→ {cp?, cpu?, cpl?, cpk}
 *
 * @param {Object} inputs
 * @param {"i-mr"|"xbar-r"|"xbar-s"|"nelson"|"capability"} inputs.mode
 * @param {number[]} [inputs.values]
 * @param {number} [inputs.n] — subgroup size for xbar-r / xbar-s
 * @param {number} [inputs.baselineEnd]
 * @param {number} [inputs.cl] — center line (nelson, capability)
 * @param {number} [inputs.sigma] — sigma estimate (nelson, capability)
 * @param {number[]} [inputs.enabledRules] — nelson only; default [1..6]
 * @param {number|null} [inputs.usl] — capability only
 * @param {number|null} [inputs.lsl] — capability only
 * @returns {Object} flat result
 */
export function analyze(inputs) {
  if (!inputs || typeof inputs.mode !== 'string') {
    throw new Error('analyze: inputs.mode (string) is required');
  }
  const mode = inputs.mode;

  if (mode === 'i-mr' || mode === 'xbar-r' || mode === 'xbar-s') {
    const values = inputs.values;
    if (!Array.isArray(values)) throw new Error('analyze: inputs.values (number[]) is required');
    let sub;
    if (mode === 'i-mr') {
      sub = computeIMR(values, 1, inputs.baselineEnd, inputs.stages, inputs.excludedIndices).subcharts;
    } else if (mode === 'xbar-r') {
      if (!Number.isFinite(inputs.n)) throw new Error('analyze: inputs.n (subgroup size) is required for xbar-r');
      sub = computeXbarR(values, inputs.n, inputs.baselineEnd, inputs.stages, inputs.excludedIndices).subcharts;
    } else {
      if (!Number.isFinite(inputs.n)) throw new Error('analyze: inputs.n (subgroup size) is required for xbar-s');
      sub = computeXbarS(values, inputs.n, inputs.baselineEnd, inputs.stages, inputs.excludedIndices).subcharts;
    }
    // Multi-stage results are arrays — fixtures keep matching scalars by
    // collapsing to the first element (which is the first stage's value).
    // For single-stage, the values are already scalars so this is a no-op.
    const collapse = (v) => Array.isArray(v) ? v[0] : v;
    const flat = {};
    for (const subId of Object.keys(sub)) {
      const s = sub[subId];
      flat[`${subId}.cl`]    = collapse(s.cl);
      flat[`${subId}.ucl`]   = collapse(s.ucl);
      flat[`${subId}.lcl`]   = collapse(s.lcl);
      flat[`${subId}.sigma`] = collapse(s.sigma);
    }
    return flat;
  }

  if (mode === 'nelson') {
    const values = inputs.values;
    if (!Array.isArray(values)) throw new Error('analyze: inputs.values is required for nelson');
    const cl = inputs.cl;
    const sigma = inputs.sigma;
    const enabled = inputs.enabledRules || DEFAULT_ENABLED_RULES;
    const violations = evaluateNelsonRules(values, cl, sigma, enabled);
    const triggered = [...new Set(violations.map(v => v.ruleId))].sort((a, b) => a - b);
    const indices = [...new Set(violations.map(v => v.index))].sort((a, b) => a - b);
    return {
      violationCount: violations.length,
      rulesTriggered: triggered,
      violationIndices: indices,
    };
  }

  if (mode === 'capability') {
    const cap = computeCapability(
      inputs.values || [],
      inputs.cl,
      inputs.sigma,
      inputs.usl ?? null,
      inputs.lsl ?? null,
    );
    return cap || {};
  }

  throw new Error(`analyze: unknown mode '${mode}'`);
}
