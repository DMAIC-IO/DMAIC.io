/**
 * D.Mike — Risk register: exports.
 *
 * The risks with their level as a table, the content with its assessment as a
 * tree. A missing rating is empty; the residual columns appear once a risk has
 * a residual rating. Pure; `t` is the translator of the module.
 */
import { assess } from '../domain/assessment.js';

/**
 * @typedef {import('../domain/model.types.js').StateModel} Model
 * @typedef {import('../../../core/table-export/descriptor.js').TableDescriptor} TableDescriptor
 * @typedef {(key: string, params?: Record<string, any>) => string} Translate
 */

const RESIDUAL_COLUMNS = ['residualProbability', 'residualImpact', 'residualLevel'];

/**
 * The visible lines; null without risks.
 * @param {Model} m @param {Translate} t @returns {TableDescriptor|null}
 */
export function riskTable(m, t) {
  if (m.risks.length === 0) return null;
  const { lines } = assess(m.risks);
  /** @param {string} prefix @param {string|null|undefined} value @returns {string} */
  const label = (prefix, value) => (value ? t(`${prefix}_${value}`) : '');
  const withResidual = m.risks.some((r) => r.residualProbability || r.residualImpact);
  return {
    title: t('tableTitle'),
    columns: ['risk', 'category', 'probability', 'impact', 'level', 'measure', ...(withResidual ? RESIDUAL_COLUMNS : []), 'owner', 'status'].map((key) => ({ label: t(key), type: 'text' })),
    rows: m.risks.map((r, i) => [
      r.name.trim() || t('unnamedRisk', { n: i + 1 }), label('category', r.category), label('rating', r.probability), label('rating', r.impact),
      label('level', lines[i].level), r.measure,
      ...(withResidual ? [label('rating', r.residualProbability), label('rating', r.residualImpact), label('level', lines[i].residual)] : []),
      r.owner, label('status', r.status),
    ]),
  };
}

/**
 * The table as rows with a header for the file export.
 * @param {Model} m @param {Translate} t @returns {(string|number|null)[][]|null}
 */
export function toRows(m, t) {
  const table = riskTable(m, t);
  return table && [table.columns.map((c) => c.label), .../** @type {(string|number|null)[][]} */ (table.rows)];
}

/**
 * Content and assessment for the JSON export.
 * @param {Model} m @returns {object}
 */
export function toTree(m) {
  const { risks } = m;
  return JSON.parse(JSON.stringify({ risks, assessment: assess(risks) }));
}
