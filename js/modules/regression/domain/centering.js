/**
 * D.Mike — Regression: tests in centered units (domain/centering.js). Pure.
 *
 * In original units the main effect of a factor with an interaction is its
 * slope where the other factor is 0, usually far outside the design. Models of
 * the DoE planner and split-plot models are therefore tested with continuous
 * factors shifted by the middle of their range. This keeps the model only if
 * it holds every lower-order term of its interactions and powers.
 */

/** @typedef {import('../../../engines/regression-engine.js').Term} Term */

/**
 * The middle of the range of a predictor.
 * @typedef {{ predictor: string, at: number }} CenterPoint
 */

/**
 * How a model is centered.
 * @typedef {object} Centering
 * @property {CenterPoint[]} points  empty when the model stays in original units
 * @property {string[]} missing  terms the model lacks for centering
 */

/** @param {Term['factors']} factors @returns {string} key of a term, independent of the factor order */
const keyOf = (factors) => JSON.stringify(factors.map((f) => [f.id, f.degree ?? 1]).sort());

/**
 * The terms next below a term: one degree less in one continuous factor.
 * Categorical factors are not shifted by centering and do not count.
 * @param {Term['factors']} factors @param {Set<string>} continuous
 * @returns {Array<Term['factors']>} without the intercept
 */
function lowerTerms(factors, continuous) {
  return factors
    .filter((f) => continuous.has(f.id))
    .map((f) => factors.map((x) => (x === f ? { ...x, degree: (x.degree ?? 1) - 1 } : x)).filter((x) => x.degree !== 0))
    .filter((rest) => rest.length > 0);
}

/**
 * The terms that are not in the model although centering would need them: the
 * lower-order terms of its interactions and powers.
 * @param {Term[]} active terms of the model
 * @param {Term[]} all terms of the degree, for the names
 * @param {Array<{ id: string, kind: string }>} predictors
 * @returns {string[]} in the order of `all`
 */
export function missingLowerTerms(active, all, predictors) {
  const continuous = new Set(predictors.filter((p) => p.kind === 'continuous').map((p) => p.id));
  const present = new Set(active.map((t) => keyOf(t.factors)));
  /** @type {Set<string>} */
  const missing = new Set();
  const open = active.map((t) => t.factors);
  while (open.length > 0) {
    for (const rest of lowerTerms(/** @type {Term['factors']} */ (open.pop()), continuous)) {
      const key = keyOf(rest);
      if (present.has(key) || missing.has(key)) continue;
      missing.add(key);
      open.push(rest);
    }
  }
  return all.filter((t) => missing.has(keyOf(t.factors))).map((t) => t.id);
}

/** @param {number[]} values @returns {number} */
const middleOf = (values) => (Math.min(...values) + Math.max(...values)) / 2;

/**
 * Continuous columns moved to the middle of their range.
 * @param {Array<{ id: string, kind: string }>} predictors @param {Record<string, any[]>} columns
 * @returns {Record<string, any[]>}
 */
export function centeredColumns(predictors, columns) {
  return Object.fromEntries(predictors.map(({ id, kind }) => {
    if (kind !== 'continuous') return [id, columns[id]];
    const mid = middleOf(columns[id]);
    return [id, columns[id].map((v) => v - mid)];
  }));
}

/**
 * Whether centering changes a model beyond its intercept: it has an
 * interaction or a power of a continuous factor.
 * @param {{ predictors: Array<{ id: string, kind: string }>, terms: Term[] }} spec
 * @returns {boolean}
 */
export function dependsOnCenter(spec) {
  const continuous = new Set(spec.predictors.filter((p) => p.kind === 'continuous').map((p) => p.id));
  return spec.terms.some((t) => lowerTerms(t.factors, continuous).length > 0);
}

/**
 * How a model is centered. Without an interaction or a power centering would
 * only change the intercept.
 * @param {{ predictors: Array<{ id: string, kind: string }>, terms: Term[] }} spec the fitted model
 * @param {Term[]} allTerms terms of the degree
 * @param {Record<string, any[]>} columns used rows
 * @returns {Centering|null} `null` when there is nothing to center
 */
export function centeringOf(spec, allTerms, columns) {
  if (!dependsOnCenter(spec)) return null;
  const missing = missingLowerTerms(spec.terms, allTerms, spec.predictors);
  if (missing.length > 0) return { points: [], missing };
  const used = new Set(spec.terms.flatMap((t) => t.factors.map((f) => f.id)));
  const points = spec.predictors
    .filter((p) => p.kind === 'continuous' && used.has(p.id))
    .map((p) => ({ predictor: p.id, at: middleOf(columns[p.id]) }));
  return { points, missing };
}
