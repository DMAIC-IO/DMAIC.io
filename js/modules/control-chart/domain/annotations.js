/**
 * D.Mike — Variables control chart (I-MR, X̄-R, X̄-S): annotations.
 *
 * An annotation belongs to a plotted point, and the subgroup size decides
 * which points exist: the single values (I-MR, n = 1) or the subgroups of n
 * values. So annotations are stored per subgroup size — `annotations` for the
 * single values, `subgroupAnnotations[n]` for subgroups of n — and apply only
 * with that size. X̄-R and X̄-S with the same n share their points. Pure.
 */
import { cloneJSON } from '../../../core/model.js';

/** @typedef {import('./analyze.js').Annotation} Annotation */

/**
 * The annotations of the points plotted at the current subgroup size.
 * @param {any} model
 * @returns {Record<string, Annotation>} point index (from 0) → annotation
 */
export function annotationsOf(model) {
  return (model.subgroupSize > 1 ? model.subgroupAnnotations?.[model.subgroupSize] : model.annotations) ?? {};
}

/**
 * The model fields after setting or removing one annotation at the current
 * subgroup size; the model itself stays unchanged.
 * @param {any} model
 * @param {number} index point, from 0
 * @param {Annotation|null} annotation `null` removes it
 * @returns {{ annotations: Record<string, Annotation>, subgroupAnnotations: Record<string, Record<string, Annotation>> }}
 */
export function withAnnotation(model, index, annotation) {
  const own = cloneJSON(annotationsOf(model));
  if (annotation) own[index] = annotation;
  else delete own[index];
  const n = model.subgroupSize;
  const subgroupAnnotations = cloneJSON(model.subgroupAnnotations);
  if (!(n > 1)) return { annotations: own, subgroupAnnotations };
  if (Object.keys(own).length > 0) subgroupAnnotations[n] = own;
  else delete subgroupAnnotations[n];
  return { annotations: cloneJSON(model.annotations), subgroupAnnotations };
}

/**
 * The other subgroup sizes that carry annotations, ascending: these
 * annotations are stored but do not apply now.
 * @param {any} model
 * @returns {number[]}
 */
export function otherAnnotatedSizes(model) {
  const sizes = Object.keys(model.subgroupAnnotations).filter((n) => Object.keys(model.subgroupAnnotations[n]).length > 0).map(Number);
  if (Object.keys(model.annotations).length > 0) sizes.push(1);
  return sizes.filter((n) => n !== model.subgroupSize).sort((a, b) => a - b);
}
