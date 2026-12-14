/**
 * D.Mike — Correlation course data (correlation-data.js)
 *
 * The fixed dataset of the correlation course (17 people: height in cm, EU shoe
 * size), preset datasets for exploring other shapes, and the statistics the
 * lesson shows step by step (deviations, products, quadrants, z-scores, r).
 * Pure logic, no DOM, no chart.
 */

/**
 * The 17 people of the lesson: height in cm (x) and EU shoe size (y).
 * @type {{x: number[], y: number[]}}
 */
export const PEOPLE = {
  x: [158, 162, 165, 167, 168, 170, 172, 174, 176, 178, 180, 181, 182, 184, 186, 189, 192],
  y: [37, 38, 39, 38, 42, 40, 41, 42, 41, 43, 42, 40, 44, 45, 44, 46, 47],
};

/** Ids of the preset datasets, in display order. */
export const PRESET_IDS = ['original', 'line-steep', 'line-flat', 'line-falling', 'cloud', 'outlier', 'u-shape', 'curve', 'funnel'];

const MEAN_X = PEOPLE.x.reduce((a, b) => a + b, 0) / PEOPLE.x.length;

/**
 * Preset datasets (cm / EU). Ranges leave room to drag a point far off.
 * @type {Object<string, {x: number[], y: number[], xRange: [number, number], yRange: [number, number]}>}
 */
export const PRESETS = {
  original: { x: PEOPLE.x.slice(), y: PEOPLE.y.slice(), xRange: [150, 200], yRange: [35, 49] },
  'line-steep': {
    x: PEOPLE.x.slice(),
    y: PEOPLE.x.map((x) => 41 + 0.5 * (x - 175)),
    xRange: [150, 200],
    yRange: [25, 55],
  },
  'line-flat': {
    x: PEOPLE.x.slice(),
    y: PEOPLE.x.map((x) => 41 + 0.1 * (x - 175)),
    xRange: [150, 200],
    yRange: [35, 49],
  },
  'line-falling': {
    x: PEOPLE.x.slice(),
    y: PEOPLE.x.map((x) => 41 - 0.3 * (x - 175)),
    xRange: [150, 200],
    yRange: [30, 52],
  },
  // Hand-picked, no relation to height.
  cloud: {
    x: PEOPLE.x.slice(),
    y: [42, 39, 44, 41, 38, 45, 40, 43, 39, 46, 41, 38, 44, 40, 43, 39, 42],
    xRange: [150, 200],
    yRange: [35, 49],
  },
  // The original people plus one tall person with small feet.
  outlier: {
    x: [...PEOPLE.x, 190],
    y: [...PEOPLE.y, 37],
    xRange: [150, 200],
    yRange: [35, 49],
  },
  // y = a(x - mean x)^2 + b: strongly related, yet r is about 0.
  'u-shape': {
    x: PEOPLE.x.slice(),
    y: PEOPLE.x.map((x) => 38 + 0.01 * (x - MEAN_X) ** 2),
    xRange: [150, 200],
    yRange: [35, 49],
  },
  // Rises with flattening slope: R² about 0.92, yet the residuals bow.
  curve: {
    x: PEOPLE.x.slice(),
    y: [40.1, 41.2, 42.3, 42.6, 43.2, 43.2, 43.9, 44.1, 44.3, 44.9, 44.7, 45.1, 45.0, 45.5, 45.4, 45.8, 45.7],
    xRange: [150, 200],
    yRange: [35, 49],
  },
  // On the original trend, spread around it growing with height (R² about 0.65).
  funnel: {
    x: PEOPLE.x.slice(),
    y: [37.3, 37.5, 38.1, 40.4, 40.7, 39.0, 42.1, 39.8, 40.2, 44.1, 44.8, 41.2, 45.5, 41.8, 42.2, 47.9, 43.4],
    xRange: [150, 200],
    yRange: [35, 49],
  },
};

/**
 * Statistics of paired values. sx and sy use n-1; r, sx, sy, zx and zy are NaN
 * for n < 2 or when a variable has no spread.
 * @param {number[]} x
 * @param {number[]} y
 * @returns {{n: number, meanX: number, meanY: number, dx: number[], dy: number[], products: number[], positiveSum: number, negativeSum: number, numerator: number, ssx: number, ssy: number, sx: number, sy: number, zx: number[], zy: number[], r: number}}
 */
export function correlationStats(x, y) {
  const n = x.length;
  const meanX = x.reduce((a, b) => a + b, 0) / n;
  const meanY = y.reduce((a, b) => a + b, 0) / n;
  const dx = x.map((v) => v - meanX);
  const dy = y.map((v) => v - meanY);
  const products = dx.map((d, i) => d * dy[i]);
  let positiveSum = 0;
  let negativeSum = 0;
  for (const p of products) {
    if (p > 0) positiveSum += p;
    else if (p < 0) negativeSum += p;
  }
  const numerator = products.reduce((a, b) => a + b, 0);
  const ssx = dx.reduce((a, d) => a + d * d, 0);
  const ssy = dy.reduce((a, d) => a + d * d, 0);
  const defined = n >= 2 && ssx > 0 && ssy > 0;
  const sx = defined ? Math.sqrt(ssx / (n - 1)) : NaN;
  const sy = defined ? Math.sqrt(ssy / (n - 1)) : NaN;
  return {
    n,
    meanX,
    meanY,
    dx,
    dy,
    products,
    positiveSum,
    negativeSum,
    numerator,
    ssx,
    ssy,
    sx,
    sy,
    zx: dx.map((d) => (defined ? d / sx : NaN)),
    zy: dy.map((d) => (defined ? d / sy : NaN)),
    r: defined ? numerator / Math.sqrt(ssx * ssy) : NaN,
  };
}

/**
 * Quadrant of a deviation pair: top-right, top-left, bottom-left, bottom-right.
 * @param {number} dx
 * @param {number} dy
 * @returns {'tr'|'tl'|'bl'|'br'|''} '' when dx or dy is 0
 */
export function quadrantOf(dx, dy) {
  if (dx === 0 || dy === 0) return '';
  if (dx > 0) return dy > 0 ? 'tr' : 'br';
  return dy > 0 ? 'tl' : 'bl';
}

/**
 * Heights in the requested unit (data are kept in cm).
 * @param {number[]} xCm
 * @param {'cm'|'mm'} unit
 * @returns {number[]}
 */
export function toUnit(xCm, unit) {
  return unit === 'mm' ? xCm.map((v) => v * 10) : xCm.slice();
}
