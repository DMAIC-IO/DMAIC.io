/**
 * D.Mike — Data collection plan: the check sheet as a table (domain/tables.js)
 *
 * For the export, the table menu and linked tables; an update of a linked table
 * matches columns by `key`: keys never change. The plan is typed text without a
 * result, so it is not linkable (io/export.js). Pure; `t` is the translator of
 * the module.
 */
import { withTotals } from '../../../core/table-export/descriptor.js';
import { countOf, totals } from './tally.js';

/**
 * @typedef {import('./model.types.js').StateModel} Model
 * @typedef {import('../../../core/table-export/descriptor.js').TableDescriptor} TableDescriptor
 * @typedef {import('../../../core/table-export/descriptor.js').TableColumn} TableColumn
 * @typedef {import('../../../core/table-link/linkable.js').TableContext} TableContext
 * @typedef {(key: string, params?: Record<string, any>) => string} Translate
 */

/**
 * The check sheet with its totals; null without categories. A linked column
 * keeps its heading, so the name is part of its key: a renamed one is a new
 * column. A category without a name has a placeholder in the export and is
 * empty in a link, since the placeholder counts the position.
 * @param {Pick<Model, 'categories'|'columns'|'counts'|'sheetTitle'>} m @param {Translate} t
 * @param {boolean} [linked] the form a link writes @returns {TableDescriptor|null}
 */
export function checkSheetTable(m, t, linked = false) {
  if (m.categories.length === 0) return null;
  const sums = totals(m);
  return {
    title: m.sheetTitle.trim() || t('tab_checksheet'),
    columns: [
      { key: 'category', label: t('category'), type: 'text' },
      ...m.columns.map((c, i) => /** @type {TableColumn} */ ({
        key: `column:${c.id}:${c.name.trim() || i + 1}`, label: c.name.trim() || t('unnamedColumn', { n: i + 1 }), type: 'numeric',
      })),
      { key: 'total', label: t('total'), type: 'numeric' },
    ],
    ...withTotals(
      m.categories.map((r, i) => [
        r.name.trim() || (linked ? null : t('unnamedCategory', { n: i + 1 })),
        ...m.columns.map((c) => countOf(m, r.id, c.id)),
        sums.rows[r.id],
      ]),
      [[t('total'), ...m.columns.map((c) => sums.columns[c.id]), sums.grand]],
    ),
  };
}

/** The linkable tables. */
export default {
  /** @param {TableContext} c */
  checksheet: ({ model, t }) => checkSheetTable(model, t, true),
};
