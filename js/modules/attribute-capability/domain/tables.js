/**
 * D.Mike — Attribute capability: the result table (domain/tables.js)
 *
 * Descriptor with raw values, for the table menu and for linked tables.
 */

/**
 * @typedef {import('../../../core/table-export/descriptor.js').TableDescriptor} TableDescriptor
 * @typedef {import('../../../core/table-link/linkable.js').TableContext} TableContext
 * @typedef {import('./model.js').Result} Result
 */

/**
 * One row per figure with value and bounds; a bound without a finite value is empty.
 * @param {Result|null} r
 * @param {'defectives'|'defects'} kind
 * @param {(key: string, params?: object) => string} t
 * @returns {TableDescriptor|null}
 */
export function figuresTable(r, kind, t) {
  if (!r) return null;
  const row = (/** @type {string} */ key, /** @type {import('./model.js').Estimate} */ e) => [t(key), e.value, e.lower, e.upper];
  return {
    title: t('tableTitle'),
    columns: [
      { key: 'figure', label: t('colFigure'), type: 'text' },
      { key: 'value', label: t('colValue'), type: 'numeric' },
      { key: 'lower', label: t('colLower'), type: 'numeric' },
      { key: 'upper', label: t('colUpper'), type: 'numeric' },
    ],
    rows: [
      row(`figRate_${kind}`, r.rate),
      row('figPpm', r.ppm),
      row('figYield', r.yield),
      row('figZ', r.z),
      row('figShifted', r.sigmaLevelShifted),
    ],
  };
}

/** The linkable tables. */
export default {
  /** @param {TableContext} c */
  figures: (c) => figuresTable(/** @type {any} */ (c.d('analysis'))?.result ?? null, c.model.kind, c.t),
};
