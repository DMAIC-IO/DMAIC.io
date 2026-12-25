/**
 * D.Mike — Attribute test: the linkable tables (domain/tables.js)
 *
 * Table descriptors with raw values, for the table menu and for linked tables.
 */

/**
 * @typedef {import('../../../core/table-export/descriptor.js').TableDescriptor} TableDescriptor
 * @typedef {import('../../../core/table-link/linkable.js').TableContext} TableContext
 */

/** Text key per prior of the Bayes view. @type {Readonly<Record<'uniform'|'jeffreys'|'sceptical', string>>} */
export const PRIOR_KEYS = Object.freeze({
  uniform: 'bayesPriorUniform', jeffreys: 'bayesPriorJeffreys', sceptical: 'bayesPriorSceptical',
});

/**
 * The Bayes view under every prior, one row each; null unless shown.
 * @param {import('./bayes.js').BayesResult|undefined} b
 * @param {(key: string, params?: object) => string} t
 * @returns {TableDescriptor|null}
 */
export function bayesTable(b, t) {
  if (b?.status !== 'ok') return null;
  const num = (/** @type {string} */ key, /** @type {string} */ label) => ({ key, label, type: /** @type {const} */ ('numeric') });
  return {
    title: t('sectionBayes'),
    rowId: ['prior'],
    columns: [
      { key: 'prior', label: t('bayesPrior'), type: 'text' }, num('priorA', 'a'), num('priorB', 'b'), num('mean', t('bayesMeanShort')),
      num('lower', t('bayesLower')), num('upper', t('bayesUpper')), num('pGreater', t('bayesPGreater')),
    ],
    rows: b.sensitivity.map((r) => [t(PRIOR_KEYS[r.prior]), r.priorA, r.priorB, r.mean, r.lower, r.upper, r.pGreater]),
  };
}

/** The linkable tables. */
export default {
  bayes: (/** @type {TableContext} */ { d, t }) => bayesTable(d('bayes'), t),
};
