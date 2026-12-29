/**
 * D.Mike — GLM regression: event probability per X (domain/probability.js). Pure.
 *
 * What a binomial fit says about the probability of the event: per X column a
 * curve over its range (continuous) or a value per level (categorical), with
 * the Wald limits of `predictGLM`. The other X are held on the logit scale:
 * continuous ones at their mean, categorical ones averaged over their levels
 * with equal weight. Means count trials, so grouped and expanded data agree.
 */
import { predictGLM } from '../../../engines/glm-engine.js';

/** Points of a curve; enough for a steep one to look smooth. */
const STEPS = 101;

/**
 * The event probability along one X.
 * @typedef {object} ProbabilityPanel
 * @property {string} name  name of the column
 * @property {number[]|null} x  positions of a continuous X
 * @property {string[]|null} levels  levels of a categorical X
 * @property {number[]} p  fitted probability
 * @property {number[]|null} lower  lower limit, `null` without a covariance
 * @property {number[]|null} upper  upper limit, `null` without a covariance
 * @property {{ x: number[], p: number[] }|null} observed  observed proportion per
 *   distinct X, only for a single continuous X
 */

/** @param {number[]} values @returns {number[]} evenly spaced positions over the range */
function gridOf(values) {
  let lo = Infinity;
  let hi = -Infinity;
  for (const v of values) { if (v < lo) lo = v; if (v > hi) hi = v; }
  return Array.from({ length: STEPS }, (_, i) => (i === STEPS - 1 ? hi : lo + ((hi - lo) * i) / (STEPS - 1)));
}

/**
 * Events over trials per distinct X, ascending.
 * @param {number[]} x @param {number[]} y @param {number[]} trials
 * @returns {{ x: number[], p: number[] }}
 */
function observedOf(x, y, trials) {
  /** @type {Map<number, { events: number, n: number }>} */
  const groups = new Map();
  x.forEach((v, i) => {
    const g = groups.get(v) ?? { events: 0, n: 0 };
    groups.set(v, { events: g.events + y[i] * trials[i], n: g.n + trials[i] });
  });
  const sorted = [...groups].sort((a, b) => a[0] - b[0]);
  return { x: sorted.map(([v]) => v), p: sorted.map(([, g]) => g.events / g.n) };
}

/**
 * The event probability along every X of a binomial fit.
 * @param {import('./analyze.js').Analysis} a
 * @param {Record<string, any[]>} [at]  positions per continuous column instead of the even grid
 * @returns {{ eventRate: number, panels: ProbabilityPanel[] }|null} `null` without a binomial fit
 */
export function probabilityOf(a, at = {}) {
  const r = a.fit;
  const fd = a.data;
  if (!r || !fd || r.family.name !== 'binomial') return null;
  const trials = fd.weights ?? fd.y.map(() => 1);
  const total = trials.reduce((s, w) => s + w, 0);
  /** @param {number[]} values @returns {number} mean over the trials */
  const meanOf = (values) => values.reduce((s, v, i) => s + v * trials[i], 0) / total;

  // The columns of the design matrix, as `buildGLMDesignMatrix` lays them out.
  let next = 1;
  const parts = fd.xCols.map((values, j) => {
    const levels = fd.xIsCat[j] ? [...new Set(values)].sort() : null;
    const part = { name: fd.xNames[j], values, levels, start: next, width: levels ? levels.length - 1 : 1 };
    next += part.width;
    return part;
  });
  const held = [1, ...parts.flatMap(({ values, levels, width }) => (levels ? new Array(width).fill(1 / levels.length) : [meanOf(values)]))];

  const panels = parts.map(({ name, values, levels, start, width }) => {
    const x = levels ? null : (at[name] ?? gridOf(values));
    const rows = (levels ?? /** @type {number[]} */ (x)).map((v, i) => {
      const row = [...held];
      if (levels) for (let k = 0; k < width; k++) row[start + k] = i === k + 1 ? 1 : 0;
      else row[start] = v;
      return row;
    });
    /** @type {any} The JSDoc of the engine does not name `ciValid`. */
    const fit = predictGLM(r, rows);
    return {
      name, x, levels: levels ? levels.map(String) : null,
      p: fit.response, lower: fit.ciValid ? fit.ciLower : null, upper: fit.ciValid ? fit.ciUpper : null,
      observed: parts.length === 1 && !levels ? observedOf(values, r.y, trials) : null,
    };
  });
  return { eventRate: meanOf(r.y), panels };
}
