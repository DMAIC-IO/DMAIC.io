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
 * `annotationColumn`, `columnAnnotations` those of every other column.
 *
 * And they belong to a worksheet row: a key of digits is a position (the
 * point index, how older versions stored every entry, which keeps working
 * as before); any other key is the id of a worksheet row (`rowIds`). A row
 * key applies to the point holding that row; for X̄ charts to the subgroup that
 * contains it. `rows` below are the row ids behind the numeric values the
 * chart plots, `null` when the sheet has no row ids. Pure.
 */
import { cloneJSON } from '../../../core/model.js';
import { resolveAnnotations, rowOfPointIn, replaceAnnotation } from '../../../core/point-annotations.js';

export { isPositionKey, resolveAnnotations, storedKeyAt } from '../../../core/point-annotations.js';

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
 * The stored annotations of the current column and subgroup size, by their
 * keys (positions and row ids).
 * @param {any} model
 * @returns {Record<string, Annotation>}
 */
export function storedAnnotationsOf(model) {
  const set = columnSet(model);
  return (model.subgroupSize > 1 ? set.subgroupAnnotations?.[model.subgroupSize] : set.annotations) ?? {};
}

/**
 * The annotations of the points plotted for the current column and subgroup size.
 * @param {any} model
 * @param {Array<string|null>|null} [rows] row id per plotted value (analysis `rows`);
 *   without them only position keys apply
 * @returns {Record<string, Annotation>} point index (from 0) → annotation
 */
export function annotationsOf(model, rows = null) {
  return resolveAnnotations(storedAnnotationsOf(model), rows, model.subgroupSize).byPoint;
}

/**
 * The row key a write to a point uses: the key of the row-anchored annotation
 * shown there, else the id of the point's first row; `null` without row ids.
 * @param {any} model
 * @param {Array<string|null>|null} rows row id per plotted value
 * @param {number} index point, from 0
 * @returns {string|null}
 */
export function rowOfPoint(model, rows, index) {
  return rowOfPointIn(storedAnnotationsOf(model), rows, index, model.subgroupSize);
}

/** @param {any} set @returns {boolean} */
const isEmpty = (set) => Object.keys(set.annotations).length + Object.keys(set.subgroupAnnotations).length === 0;

/**
 * The model fields after setting or removing one annotation for the current
 * column and subgroup size; the model itself stays unchanged. With `row` the
 * entry is stored under the row id and replaces the position entry it shows,
 * so an old entry follows its row from its next write on.
 * @param {any} model
 * @param {number} index point, from 0
 * @param {Annotation|null} annotation `null` removes it
 * @param {string|null} [row] row key of the point (`rowOfPoint`), `null` without row ids
 * @returns {Record<string, any>}
 */
export function withAnnotation(model, index, annotation, row = null) {
  const own = replaceAnnotation(storedAnnotationsOf(model), index, annotation, row);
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
