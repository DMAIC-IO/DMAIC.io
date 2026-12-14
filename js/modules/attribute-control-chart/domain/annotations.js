/**
 * D.Mike — Attribute control chart: annotations.
 *
 * An annotation belongs to a plotted point, and the plotted points depend on
 * the columns: the defects column and, for the p and u charts, the sample size
 * column. `annotations` holds the annotations of `annotationPair`,
 * `pairAnnotations` those of every other pair; only the annotations of the
 * pair charted now apply. The size column is compared only for chart types
 * that use it. Pure.
 */
import { cloneJSON } from '../../../core/model.js';
import { getAttributeChartType } from '../../../engines/attribute-control-chart-engine.js';

/** @typedef {{ comment: string, excluded: boolean, date: string, user: string }} Annotation */

/**
 * Whether two references mean the same column.
 * @param {any} a @param {any} b
 * @returns {boolean}
 */
export function sameColumn(a, b) {
  if (!a || !b) return false;
  return a.instanceId === b.instanceId && a.sheetId === b.sheetId && a.columnId === b.columnId;
}

/**
 * Whether the chart type of the model plots a sample size column.
 * @param {any} model
 * @returns {boolean}
 */
const usesSize = (model) => Boolean(getAttributeChartType(model.chartTypeId)?.requiresSampleSize);

/**
 * Whether a stored pair is the pair charted now.
 * @param {any} model
 * @param {{ defectsRef: any, sizeRef: any }} pair
 * @returns {boolean}
 */
function isCurrent(model, pair) {
  return sameColumn(pair.defectsRef, model.defectsRef) && (!usesSize(model) || sameColumn(pair.sizeRef, model.sizeRef));
}

/** Without a recorded pair the annotations apply to the one charted. @param {any} model @returns {boolean} */
const ownsPair = (model) => !model.annotationPair || isCurrent(model, model.annotationPair);

/**
 * The annotations of the points plotted for the current column pair.
 * @param {any} model
 * @returns {Record<string, Annotation>} point index (from 0) → annotation
 */
export function annotationsOf(model) {
  if (ownsPair(model)) return model.annotations;
  return model.pairAnnotations.find((/** @type {any} */ s) => isCurrent(model, s))?.annotations ?? {};
}

/**
 * The model fields after setting or removing one annotation for the current
 * pair; the model itself stays unchanged.
 * @param {any} model
 * @param {number} index point, from 0
 * @param {Annotation|null} annotation `null` removes it
 * @returns {Record<string, any>}
 */
export function withAnnotation(model, index, annotation) {
  const own = cloneJSON(annotationsOf(model));
  if (annotation) own[index] = annotation;
  else delete own[index];
  const pair = cloneJSON({ defectsRef: model.defectsRef, sizeRef: model.sizeRef });
  if (ownsPair(model)) return { annotations: own, annotationPair: pair };
  const others = model.pairAnnotations.filter((/** @type {any} */ s) => !isCurrent(model, s));
  return { pairAnnotations: cloneJSON(Object.keys(own).length > 0 ? [...others, { ...pair, annotations: own }] : others) };
}
