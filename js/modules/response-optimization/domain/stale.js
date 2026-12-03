/**
 * D.Mike — response optimization: does the stored optimum belong to the
 * current inputs? Pure.
 *
 * A run stores a `basis` with its optimum: one hash of the models (equation
 * and factor limits) and one of the effective specifications. An optimum of an
 * older version has none; it is checked by evaluating the models again at the
 * stored factor settings.
 */
import { hashText } from '../../../core/model-record.js';
import { predictFromModel, desirabilityIndividual, combinedDesirability } from '../../../engines/response-optimization-engine.js';
import { factorsOf } from './models.js';

/**
 * @typedef {import('./models.js').ModelRecord} ModelRecord
 * @typedef {import('./models.js').SpecEntry} SpecEntry
 * @typedef {{ models: string, specs: string }} Basis
 * @typedef {'modelMissing'|'modelsChanged'|'specsChanged'} StaleReason
 */

/** Relative tolerance when an old optimum is evaluated again. */
const REL_TOL = 1e-6;

/**
 * What the prediction of a model and its search range depend on; name and
 * time stamps do not count.
 * @param {ModelRecord} r
 * @returns {unknown[]}
 */
function equationOf(r) {
  return [
    r.coef ?? null,
    r.family?.link ?? null,
    r.family ? r.terms ?? null : null,
    r.spec ? null : r.termSet ?? null,
    (r.spec?.predictors ?? []).map((/** @type {any} */ p) => [p.id, p.kind, p.levels ?? null, p.reference ?? null]),
    (r.spec?.terms ?? []).map((/** @type {any} */ t) => (t.factors ?? []).map((/** @type {any} */ f) => [f.id, f.degree ?? 1])),
    factorsOf(r).map((f) => [f.name, f.low ?? null, f.high ?? null]),
  ];
}

/**
 * The effective part of a specification; the target counts only for its goal.
 * @param {SpecEntry} s
 * @returns {unknown[]}
 */
const effectOf = (s) => [s.kind, s.lower, s.upper, s.kind === 'target' ? s.target : null, s.weight];

/**
 * The basis of an optimum over these models and effective specifications.
 * @param {ModelRecord[]} models in the order of the optimum
 * @param {Record<string, SpecEntry>} specs effective specifications by model id
 * @returns {Basis}
 */
export function basisOf(models, specs) {
  return {
    models: hashText(JSON.stringify(models.map(equationOf))),
    specs: hashText(JSON.stringify(models.map((m) => effectOf(specs[m.id])))),
  };
}

/**
 * Equal up to rounding; a missing value equals only a non-finite one.
 * @param {number|null|undefined} stored @param {number} now @returns {boolean}
 */
function near(stored, now) {
  if (typeof stored !== 'number') return !Number.isFinite(now);
  return Math.abs(stored - now) <= REL_TOL * Math.max(1, Math.abs(stored));
}

/**
 * Check an optimum without a basis by evaluating it again.
 * @param {{ xOpt: readonly any[], yPredictions: readonly any[], dPerResponse: readonly any[], D: number }} result
 * @param {ModelRecord[]} models
 * @param {Record<string, SpecEntry>} specs
 * @returns {StaleReason|null}
 */
function evaluatedReason(result, models, specs) {
  const x = [...result.xOpt];
  const y = models.map((m) => predictFromModel({ ...m, factorSpec: factorsOf(m) }, x));
  if (y.some((v, i) => !near(result.yPredictions[i], v))) return 'modelsChanged';
  const d = models.map((m, i) => {
    const s = specs[m.id];
    return desirabilityIndividual(y[i], s.kind, s.lower, s.target, s.upper);
  });
  const D = combinedDesirability(d, models.map((m) => specs[m.id].weight));
  return d.some((v, i) => !near(result.dPerResponse[i], v)) || !near(result.D, D) ? 'specsChanged' : null;
}

/**
 * Why the stored optimum does not belong to the current inputs, or `null`.
 * @param {{ modelRefs: readonly string[], result: any, basis?: Basis }} optimization
 * @param {ModelRecord[]} records readable models
 * @param {Record<string, SpecEntry>} specs effective specifications by model id
 * @returns {StaleReason|null}
 */
export function staleReasonOf(optimization, records, specs) {
  const { modelRefs, result, basis } = optimization;
  const models = modelRefs.map((id) => records.find((r) => r.id === id)).filter((r) => r !== undefined);
  if (models.length < modelRefs.length) return 'modelMissing';
  const selected = records.filter((r) => specs[r.id]?.selected);
  const sameSelection = selected.length === models.length && models.every((m) => specs[m.id]?.selected);
  if (!basis) return evaluatedReason(result, models, specs) ?? (sameSelection ? null : 'specsChanged');
  const now = basisOf(models, specs);
  if (now.models !== basis.models) return 'modelsChanged';
  return now.specs === basis.specs && sameSelection ? null : 'specsChanged';
}
