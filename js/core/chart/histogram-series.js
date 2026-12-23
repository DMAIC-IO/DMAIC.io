/**
 * D.Mike — Histogram series math (histogram-series.js)
 * Pure functions, no DOM: shared bins across several series, box statistics,
 * moments and Pareto cumulation. Used by the series path of types/histogram.js.
 */

import { niceNum } from './chart-core.js';

// ─── Binning Engine ─────────────────────────────────────────
/**
 * Sturges bin count with a floor of 3.
 * @param {number} n - number of values
 * @returns {number}
 */
export function autoBinCount(n) {
  return Math.max(3, Math.ceil(Math.log2(n) + 1));
}

/**
 * Count values into [edge, upper) bins; the last bin is closed.
 * @param {number[]} values
 * @param {number} globalMin
 * @param {number} globalMax
 * @param {number} binWidth
 * @returns {{xMin:number,xMax:number,count:number}[]}
 */
export function computeBins(values, globalMin, globalMax, binWidth) {
  const bins = [];
  let edge = globalMin;
  while (edge < globalMax - binWidth * 0.0001) {
    const upper = Math.min(edge + binWidth, globalMax);
    let count = 0;
    for (let i = 0; i < values.length; i++) {
      const v = values[i];
      if (upper >= globalMax) {
        if (v >= edge && v <= upper) count++;
      } else if (v >= edge && v < upper) count++;
    }
    bins.push({ xMin: edge, xMax: upper, count });
    edge = upper;
  }
  return bins;
}

/**
 * Min, max and value count over all visible series.
 * @param {{values:number[],visible?:boolean}[]} seriesData
 * @returns {{min:number,max:number,count:number}}
 */
export function globalRange(seriesData) {
  const allVals = [];
  seriesData.forEach(s => {
    if (s.visible === false) return;
    allVals.push(...s.values);
  });
  if (!allVals.length) return { min: 0, max: 1, count: 0 };
  return { min: Math.min(...allVals), max: Math.max(...allVals), count: allVals.length };
}

/**
 * Nice automatic bin width over all visible series.
 * @param {{values:number[],visible?:boolean}[]} seriesData
 * @returns {number}
 */
export function autoBinWidth(seriesData) {
  const range = globalRange(seriesData);
  if (range.count === 0) return 1;
  const nBins = autoBinCount(range.count);
  const raw = (range.max - range.min) / nBins;
  if (raw <= 0) return 1;
  return niceNum(raw, true);
}

/**
 * Bin all series on one shared set of edges; hidden series yield [].
 * @param {{values:number[],visible?:boolean}[]} seriesData
 * @param {number|null} [binWidth] - automatic when falsy
 * @returns {{bins:{xMin:number,xMax:number,count:number}[][],globalMin:number,globalMax:number,binWidth:number}}
 */
export function binAll(seriesData, binWidth) {
  const range = globalRange(seriesData);
  if (range.count === 0) return { bins: [], globalMin: 0, globalMax: 1, binWidth: 1 };
  const bw = binWidth || autoBinWidth(seriesData);
  const gMin = Math.floor(range.min / bw) * bw;
  let gMax = Math.ceil(range.max / bw) * bw;
  if (gMax <= gMin) gMax = gMin + bw;
  const result = [];
  seriesData.forEach(s => {
    if (s.visible === false) { result.push([]); return; }
    result.push(computeBins(s.values, gMin, gMax, bw));
  });
  return { bins: result, globalMin: gMin, globalMax: gMax, binWidth: bw };
}

/**
 * Classes per decade a log axis may use; the powers of ten stay class edges.
 * No finer ones: the axis always spans whole decades, their bars would be
 * thinner than the gap between them.
 */
const PER_DECADE = [1, 2, 3, 4, 5, 10, 20, 50];

/**
 * Class width in decades whose number of classes is closest to `wanted`.
 * @param {number} span - range of the values in decades
 * @param {number} wanted
 * @returns {number}
 */
function logClassWidth(span, wanted) {
  if (!(span > 0)) return 1;
  const raw = span / wanted;
  if (raw > 1) return Math.max(1, Math.round(niceNum(raw, true)));
  let best = 1;
  for (const k of PER_DECADE) {
    if (Math.abs(Math.log(raw * k)) < Math.abs(Math.log(raw * best))) best = k;
  }
  return 1 / best;
}

/**
 * Like `binAll`, with classes of equal width on a log10 axis: values <= 0 are
 * left out, a value on an edge belongs to the class above it.
 * @param {{values:number[],visible?:boolean}[]} seriesData
 * @returns {{bins:{xMin:number,xMax:number,count:number}[][],globalMin:number,globalMax:number,logWidth:number}}
 *   `logWidth` is the class width in decades; no bins without a positive value
 */
export function binAllLog(seriesData) {
  let min = Infinity;
  let max = -Infinity;
  let n = 0;
  for (const s of seriesData) {
    if (s.visible === false) continue;
    for (const v of s.values) {
      if (!(v > 0)) continue;
      n++;
      if (v < min) min = v;
      if (v > max) max = v;
    }
  }
  if (n === 0) return { bins: [], globalMin: 1, globalMax: 10, logWidth: 1 };
  const logWidth = logClassWidth(Math.log10(max) - Math.log10(min), autoBinCount(n));
  // The tolerance keeps float noise from adding an empty class at an edge.
  const first = Math.floor(Math.log10(min) / logWidth + 1e-9);
  const last = Math.max(first + 1, Math.ceil(Math.log10(max) / logWidth - 1e-9));
  const edges = [];
  for (let k = first; k <= last; k++) {
    const edge = Number((10 ** (k * logWidth)).toPrecision(12));
    edges.push(Math.min(Number.MAX_VALUE, Math.max(Number.MIN_VALUE, edge)));
  }
  const bins = seriesData.map((s) => {
    if (s.visible === false) return [];
    const out = edges.slice(0, -1).map((xMin, i) => ({ xMin, xMax: edges[i + 1], count: 0 }));
    for (const v of s.values) {
      if (!(v > 0)) continue;
      let i = Math.min(out.length - 1, Math.max(0, Math.floor(Math.log10(v) / logWidth) - first));
      if (i + 1 < out.length && v >= edges[i + 1]) i++;
      else if (i > 0 && v < edges[i]) i--;
      out[i].count++;
    }
    return out;
  });
  return { bins, globalMin: edges[0], globalMax: edges[edges.length - 1], logWidth };
}

// ─── Statistics Engine ──────────────────────────────────────
/**
 * Linear-interpolated percentile of a sorted array.
 * @param {number[]} sorted
 * @param {number} p - 0..100
 * @returns {number}
 */
export function percentile(sorted, p) {
  const n = sorted.length;
  const k = (p / 100) * (n - 1);
  const f = Math.floor(k);
  const c = k - f;
  if (f + 1 < n) return sorted[f] + c * (sorted[f + 1] - sorted[f]);
  return sorted[f];
}

// ─── Boxplot Stats ──────────────────────────────────────────
/**
 * Box-plot statistics (1.5 IQR whiskers) of a value list.
 * @param {number[]} values
 * @returns {{min:number,max:number,q1:number,median:number,q3:number,whiskerLo:number,whiskerHi:number,outliers:number[],mean:number,n:number}|null}
 */
export function computeBoxStats(values) {
  if (!values || values.length === 0) return null;
  const s = values.slice().sort((a, b) => a - b);
  const n = s.length;
  const q1 = percentile(s, 25);
  const median = percentile(s, 50);
  const q3 = percentile(s, 75);
  const iqr = q3 - q1;
  const wLo = q1 - 1.5 * iqr;
  const wHi = q3 + 1.5 * iqr;
  let whiskerLo = s[0], whiskerHi = s[n - 1];
  for (let i = 0; i < n; i++) { if (s[i] >= wLo) { whiskerLo = s[i]; break; } }
  for (let i = n - 1; i >= 0; i--) { if (s[i] <= wHi) { whiskerHi = s[i]; break; } }
  const outliers = [];
  for (let i = 0; i < n; i++) {
    if (s[i] < whiskerLo || s[i] > whiskerHi) outliers.push(s[i]);
  }
  const mean = values.reduce((a, b) => a + b, 0) / n;
  return { min: s[0], max: s[n - 1], q1, median, q3, whiskerLo, whiskerHi, outliers, mean, n };
}

/**
 * Count, mean and sample standard deviation of a value list.
 * @param {number[]} values
 * @returns {{ n: number, mean: number, sd: number }} sd is 0 for fewer than two values
 */
export function seriesMoments(values) {
  const n = values ? values.length : 0;
  if (n === 0) return { n: 0, mean: 0, sd: 0 };
  let sum = 0;
  for (const v of values) sum += v;
  const mean = sum / n;
  if (n < 2) return { n, mean, sd: 0 };
  let ss = 0;
  for (const v of values) ss += (v - mean) ** 2;
  return { n, mean, sd: Math.sqrt(ss / (n - 1)) };
}

/**
 * Cumulative percentage at the right edge of every bin.
 * @param {{ count: number }[]} bins
 * @returns {number[]} same length as bins; all 0 when the total count is 0
 */
export function cumulativePercent(bins) {
  let total = 0;
  for (const b of bins) total += b.count;
  let cum = 0;
  return bins.map((b) => {
    cum += b.count;
    return total > 0 ? (cum / total) * 100 : 0;
  });
}
