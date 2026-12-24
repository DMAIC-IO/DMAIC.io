/**
 * D.Mike — GLM regression: the result tables (domain/tables.js)
 *
 * Table descriptors with raw values, for the table menu and for linked tables.
 * An update of a linked table matches columns by `key`: keys never change.
 */
import { finiteOrNull } from '../../../core/api/api-results.js';
import { analyze } from './analyze.js';

/**
 * @typedef {import('../../../core/table-export/descriptor.js').TableDescriptor} TableDescriptor
 * @typedef {import('../../../core/table-export/descriptor.js').TableColumn} TableColumn
 * @typedef {import('../../../core/table-link/linkable.js').TableContext} TableContext
 * @typedef {(key: string, params?: object) => string} T
 */

/** @param {string} key @param {string} label @returns {TableColumn} */
const numeric = (key, label) => ({ key, label, type: 'numeric' });

/**
 * The effect ratio of a family. Odds and rate ratio have keys of their own: a
 * linked column keeps its heading, so the other ratio must not land in it.
 * @param {any} r result of the fit
 * @returns {{ key: string, label: string, of: (j: number) => any[] }|null} `of`: value and interval of term `j`
 */
function ratioOf(r) {
  if (r.family.name === 'binomial') {
    return { key: 'oddsRatio', label: 'oddsRatioShort', of: (j) => [r.oddsRatios?.[j]?.or, r.oddsRatios?.[j]?.lower, r.oddsRatios?.[j]?.upper] };
  }
  if (r.family.name === 'poisson' || r.family.name === 'negbin') {
    return { key: 'rateRatio', label: 'rateRatioShort', of: (j) => [r.rateRatios?.[j]?.rr, r.rateRatios?.[j]?.lower, r.rateRatios?.[j]?.upper] };
  }
  return null;
}

/**
 * The coefficient table: value and interval in columns of their own, the ratio
 * empty for the intercept. The significance stars, a mark of p, are left out.
 * @param {any} r result of the fit, `null` without one
 * @param {T} t
 * @returns {TableDescriptor|null}
 */
export function coefficientTable(r, t) {
  if (!r?.terms?.length) return null;
  const lo = t('common.tableExport.ciLow');
  const hi = t('common.tableExport.ciHigh');
  const coefficient = t('coefficient');
  const ratio = ratioOf(r);
  const ratioLabel = ratio ? t(ratio.label) : '';
  return {
    title: t('coefTable'),
    columns: [
      { key: 'term', label: t('term'), type: 'text' },
      numeric('coefficient', coefficient), numeric('ciLow', `${coefficient} – ${lo}`), numeric('ciHigh', `${coefficient} – ${hi}`),
      numeric('se', t('common.sym.se')), numeric('z', t('common.sym.z')), numeric('p', t('pValue')),
      ...(ratio ? [
        numeric(ratio.key, ratioLabel), numeric(`${ratio.key}CiLow`, `${ratioLabel} – ${lo}`), numeric(`${ratio.key}CiHigh`, `${ratioLabel} – ${hi}`),
      ] : []),
    ],
    rows: r.terms.map((/** @type {string} */ term, /** @type {number} */ j) => [
      term,
      ...[r.coefficients[j], r.ciLower[j], r.ciUpper[j], r.stdErrors[j], r.zValues[j], r.pValues[j],
        ...(ratio ? (j === 0 ? [null, null, null] : ratio.of(j)) : [])].map(finiteOrNull),
    ]),
  };
}

/**
 * The VIF per predictor; the warning mark, derived from it, is left out.
 * @param {any} r result of the fit, `null` without one
 * @param {T} t
 * @returns {TableDescriptor|null} `null` without VIFs
 */
export function vifTable(r, t) {
  if (!r?._vifs?.length) return null;
  return {
    title: t('common.sym.vif'),
    columns: [{ key: 'term', label: t('term'), type: 'text' }, numeric('vif', t('common.sym.vif'))],
    rows: r._vifs.map((/** @type {number} */ v, /** @type {number} */ j) => [r.terms[j + 1], finiteOrNull(v)]),
  };
}

/** The linkable tables. */
export default {
  /** @param {TableContext} c */
  coefficients: ({ model, src, t }) => coefficientTable(analyze(model, src).fit, t),
  /** @param {TableContext} c */
  vif: ({ model, src, t }) => vifTable(analyze(model, src).fit, t),
};
