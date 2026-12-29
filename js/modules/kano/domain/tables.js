/**
 * D.Mike — Kano: the result table (domain/tables.js)
 *
 * Table descriptor with raw values, for the table menu and for linked tables.
 * An update of a linked table matches columns by `key`: keys never change.
 */
import { finiteOrNull } from '../../../core/api/api-results.js';

/**
 * @typedef {import('../../../core/table-export/descriptor.js').TableDescriptor} TableDescriptor
 * @typedef {import('../../../core/table-export/descriptor.js').TableColumn} TableColumn
 * @typedef {import('../../../core/table-link/linkable.js').TableContext} TableContext
 * @typedef {(key: string, params?: object) => string} T
 */

/** @param {string} key @param {string} label @returns {TableColumn} */
const numeric = (key, label) => ({ key, label, type: 'numeric' });

/** The categories that are counted; also the keys of their columns. */
const CODES = Object.freeze(/** @type {const} */ (['M', 'O', 'A', 'I', 'R', 'Q']));

/**
 * Counts, category and coefficients per item, unrounded; the mean importance
 * only while importance is asked for.
 * @param {import('./model.types.js').StateModel} model
 * @param {import('./evaluate.js').KanoEvaluation|null} evaluation derived `evaluation`
 * @param {T} t
 * @returns {TableDescriptor|null} `null` without items
 */
export function resultTable({ options }, evaluation, t) {
  if (!evaluation?.rows?.length) return null;
  const importance = !!options.importance;
  return {
    title: t('resultTitle'),
    columns: [
      { key: 'item', label: t('colItem'), type: 'text' },
      ...CODES.map((c) => numeric(c, t(`code${c}`))),
      { key: 'category', label: t('colCategory'), type: 'text' },
      numeric('cs', t('colCs')), numeric('ds', t('colDs')),
      ...(importance ? [numeric('importanceMean', t('colImportanceMean'))] : []),
    ],
    rows: evaluation.rows.map((r) => [
      r.label, ...CODES.map((c) => finiteOrNull(r.counts[c])), r.category ? t(`cat${r.category}`) : null,
      finiteOrNull(r.cs), finiteOrNull(r.ds), ...(importance ? [finiteOrNull(r.importanceMean)] : []),
    ]),
  };
}

/** The linkable tables. The answers of a respondent are input. */
export default {
  /** @param {TableContext} c */
  result: ({ model, d, t }) => resultTable(model, d('evaluation'), t),
};
