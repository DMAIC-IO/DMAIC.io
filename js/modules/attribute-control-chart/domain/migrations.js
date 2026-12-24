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

/**
 * '1.1→1.2': annotation keys became text — a key of digits stays a position,
 * any other key is a worksheet row id. Stored keys are text in JSON already, so
 * the step changes nothing: old annotations keep their positions until their
 * next write.
 * @param {Record<string, any>} json
 * @returns {Record<string, any>}
 */
export function from11(json) {
  return json;
}

/**
 * '1.2→1.3': stages and the historical values per chart type start empty; the
 * chart computes as before.
 * @param {Record<string, any>} json
 * @returns {Record<string, any>}
 */
export function from12(json) {
  return { ...json, stagesText: '', historicalP: null, historicalC: null, historicalU: null };
}

/**
 * '1.3→1.4': the stage column and the label column start empty; the typed
 * boundaries apply as before.
 * @param {Record<string, any>} json
 * @returns {Record<string, any>}
 */
export function from13(json) {
  return { ...json, stageRef: null, labelRef: null };
}
