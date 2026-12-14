/**
 * D.Mike — Attribute control chart: migrations. Pure.
 */

/**
 * '0→1.0': states without `_schema` already have the 1.0 form.
 * @param {Record<string, any>} json
 * @returns {Record<string, any>}
 */
export function from0(json) {
  return json;
}

/**
 * '1.0→1.1': point annotations (`annotations`, the pair they belong to and
 * the annotations of other pairs) start empty.
 * @param {Record<string, any>} json
 * @returns {Record<string, any>}
 */
export function from10(json) {
  return { ...json, annotations: {}, annotationPair: null, pairAnnotations: [] };
}
