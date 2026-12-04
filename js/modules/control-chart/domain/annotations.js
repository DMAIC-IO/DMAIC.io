/**
 * D.Mike — Variables control chart (I-MR, X̄-R, X̄-S): annotations.
 *
 * An annotation belongs to a plotted point, and the subgroup size decides
 * which points exist: the single values (I-MR, n = 1) or the subgroups of n
 * values. So annotations are stored per subgroup size — `annotations` for the
 * single values, `subgroupAnnotations[n]` for subgroups of n — and apply only
 * with that size. X̄-R and X̄-S with the same n share their points.
 *
 * They also belong to a column: these two fields hold the annotations of
 * `annotationColumn`, `columnAnnotations` those of every other column. Pure.
 */
import { cloneJSON } from '../../../core/model.js';

/** @typedef {import('./analyze.js').Annotation} Annotation */

/**
 * Whether two references mean the same column.
 * @param {any} a @param {any} b
 * @returns {boolean}
 */
export function sameColumn(a, b) {
  if (!a || !b) return false;
  return a.instanceId === b.instanceId && a.sheetId === b.sheetId && a.columnId === b.columnId;
}

/** Without a recorded column the annotations apply to the one charted. @param {any} model @returns {boolean} */
const ownsColumn = (model) => !model.annotationColumn || sameColumn(model.annotationColumn, model.columnRef);

/**
 * The annotations of the charted column.
 * @param {any} model
 * @returns {{ annotations?: Record<string, Annotation>, subgroupAnnotations?: Record<string, Record<string, Annotation>> }}
 */
function columnSet(model) {
  if (ownsColumn(model)) return model;
  return model.columnAnnotations.find((/** @type {any} */ s) => sameColumn(s.columnRef, model.columnRef)) ?? {};
}

/**
 * The annotations of the points plotted for the current column and subgroup size.
 * @param {any} model
 * @returns {Record<string, Annotation>} point index (from 0) → annotation
 */
export function annotationsOf(model) {
  const set = columnSet(model);
  return (model.subgroupSize > 1 ? set.subgroupAnnotations?.[model.subgroupSize] : set.annotations) ?? {};
}

/** @param {any} set @returns {boolean} */
const isEmpty = (set) => Object.keys(set.annotations).length + Object.keys(set.subgroupAnnotations).length === 0;

/**
 * The model fields after setting or removing one annotation for the current
 * column and subgroup size; the model itself stays unchanged.
 * @param {any} model
 * @param {number} index point, from 0
 * @param {Annotation|null} annotation `null` removes it
 * @returns {Record<string, any>}
 */
export function withAnnotation(model, index, annotation) {
  const own = cloneJSON(annotationsOf(model));
  if (annotation) own[index] = annotation;
  else delete own[index];
  const set = columnSet(model);
  const next = { annotations: cloneJSON(set.annotations ?? {}), subgroupAnnotations: cloneJSON(set.subgroupAnnotations ?? {}) };
  const n = model.subgroupSize;
  if (!(n > 1)) next.annotations = own;
  else if (Object.keys(own).length > 0) next.subgroupAnnotations[n] = own;
  else delete next.subgroupAnnotations[n];
  const columnRef = cloneJSON(model.columnRef);
  if (ownsColumn(model)) return { ...next, annotationColumn: columnRef };
  const others = model.columnAnnotations.filter((/** @type {any} */ s) => !sameColumn(s.columnRef, columnRef));
  return { columnAnnotations: cloneJSON(isEmpty(next) ? others : [...others, { columnRef, ...next }]) };
}

/**
 * Whether other columns carry annotations: stored, but not applied now.
 * @param {any} model
 * @returns {boolean}
 */
export function hasOtherColumnAnnotations(model) {
  return (!ownsColumn(model) && !isEmpty(model))
    || model.columnAnnotations.some((/** @type {any} */ s) => !sameColumn(s.columnRef, model.columnRef));
}

/**
 * The other subgroup sizes of the charted column that carry annotations,
 * ascending: these annotations are stored but do not apply now.
 * @param {any} model
 * @returns {number[]}
 */
export function otherAnnotatedSizes(model) {
  const { annotations = {}, subgroupAnnotations = {} } = columnSet(model);
  const sizes = Object.keys(subgroupAnnotations).filter((n) => Object.keys(subgroupAnnotations[n]).length > 0).map(Number);
  if (Object.keys(annotations).length > 0) sizes.push(1);
  return sizes.filter((n) => n !== model.subgroupSize).sort((a, b) => a - b);
}
