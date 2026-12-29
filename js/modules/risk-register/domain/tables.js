/**
 * D.Mike — Risk register: the risk list (domain/tables.js)
 *
 * For the exports, the table menu and linked tables; an update of a linked
 * table matches columns by `key`: keys never change. Pure; `t` is the
 * translator of the module.
 */
import { assess } from './assessment.js';

/**
 * @typedef {import('./model.types.js').StateModel} Model
 * @typedef {import('../../../core/table-export/descriptor.js').TableDescriptor} TableDescriptor
 * @typedef {import('../../../core/table-link/linkable.js').TableContext} TableContext
 * @typedef {(key: string, params?: Record<string, any>) => string} Translate
 */

const RESIDUAL_COLUMNS = ['residualProbability', 'residualImpact', 'residualLevel'];

/**
 * The visible lines with their level; null without risks. As export a missing
 * rating is an empty text, an unnamed risk has a placeholder, and the residual
 * columns appear once a risk has a residual rating. A link always has these
 * columns and leaves both empty: the placeholder counts the position, so it
 * would name another risk after one before it is gone.
 * @param {Model} m @param {Translate} t @param {boolean} [linked] the form a link writes @returns {TableDescriptor|null}
 */
export function riskTable(m, t, linked = false) {
  if (m.risks.length === 0) return null;
  const { lines } = assess(m.risks);
  /** @param {string|null|undefined} value @returns {string|null} */
  const cell = (value) => value || (linked ? null : '');
  /** @param {string} prefix @param {string|null|undefined} value @returns {string|null} */
  const label = (prefix, value) => cell(value && t(`${prefix}_${value}`));
  const withResidual = linked || m.risks.some((r) => r.residualProbability || r.residualImpact);
  return {
    title: t('tableTitle'),
    rowId: ['risk'],
    columns: ['risk', 'category', 'probability', 'impact', 'level', 'measure', ...(withResidual ? RESIDUAL_COLUMNS : []), 'owner', 'status']
      .map((key) => ({ key, label: t(key), type: 'text' })),
    rows: m.risks.map((r, i) => [
      r.name.trim() || (linked ? null : t('unnamedRisk', { n: i + 1 })), label('category', r.category), label('rating', r.probability), label('rating', r.impact),
      label('level', lines[i].level), cell(r.measure),
      ...(withResidual ? [label('rating', r.residualProbability), label('rating', r.residualImpact), label('level', lines[i].residual)] : []),
      cell(r.owner), label('status', r.status),
    ]),
  };
}

/** The linkable tables. */
export default {
  /** @param {TableContext} c */
  risks: ({ model, t }) => riskTable(model, t, true),
};
