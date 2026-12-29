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

/** Text key per prior of the Bayes view. @type {Readonly<Record<'uniform'|'jeffreys'|'evenOdds', string>>} */
export const PRIOR_KEYS = Object.freeze({
  uniform: 'bayesPriorUniform', jeffreys: 'bayesPriorJeffreys', evenOdds: 'bayesPriorEvenOdds',
});

/**
 * The Bayes view under every prior, one row each; null unless shown.
 * @param {import('./bayes.js').BayesResult|null|undefined} b
 * @param {(key: string, params?: object) => string} t
 * @returns {TableDescriptor|null}
 */
export function bayesTable(b, t) {
  if (b?.status !== 'ok') return null;
  const num = (/** @type {string} */ key, /** @type {string} */ label) => ({ key, label, type: /** @type {const} */ ('numeric') });
  return {
    title: t('bayesView'),
    rowId: ['prior'],
    columns: [
      { key: 'prior', label: t('bayesPrior'), type: 'text' }, num('priorA', 'a'), num('priorB', 'b'), num('mean', t('bayesMeanShort')),
      num('lower', t('bayesLower')), num('upper', t('bayesUpper')), num('limit', t('bayesLimitShort')), num('pMet', t('bayesPMetShort')),
    ],
    rows: b.sensitivity.map((r) => [t(PRIOR_KEYS[r.prior]), r.priorA, r.priorB, r.mean, r.lower, r.upper, r.limit, r.pMet]),
  };
}

/** The linkable tables. */
export default {
  /** @param {TableContext} c */
  figures: (c) => figuresTable(/** @type {any} */ (c.d('analysis'))?.result ?? null, c.model.kind, c.t),
  /** @param {TableContext} c */
  bayes: (c) => bayesTable(/** @type {any} */ (c.d('bayes')), c.t),
};
