/**
 * D.Mike — Data collection plan: exports.
 *
 * The plan and the check sheet as tables, the content with its totals as a
 * tree. Pure; `t` is the translator of the module.
 */
import { countOf, totals } from '../domain/tally.js';

/**
 * @typedef {import('../domain/model.types.js').StateModel} Model
 * @typedef {import('../../../core/table-export/descriptor.js').TableDescriptor} TableDescriptor
 * @typedef {(key: string, params?: Record<string, any>) => string} Translate
 */

/**
 * The plan; null without rows.
 * @param {Pick<Model, 'items'>} m @param {Translate} t @returns {TableDescriptor|null}
 */
export function planTable(m, t) {
  if (m.items.length === 0) return null;
  const keys = ['metric', 'definition', 'dataType', 'source', 'sample', 'owner', 'period', 'msaStatus'];
  return {
    title: t('tab_plan'),
    columns: keys.map((k) => ({ label: t(k), type: 'text' })),
    rows: m.items.map((x) => [
      x.metric, x.definition, x.dataType === '' ? null : t(`dataType_${x.dataType}`),
      x.source, x.sample, x.owner, x.period, t(`msa_${x.msaStatus}`),
    ]),
  };
}

/**
 * The check sheet with its totals; null without categories.
 * @param {Pick<Model, 'categories'|'columns'|'counts'|'sheetTitle'>} m @param {Translate} t @returns {TableDescriptor|null}
 */
export function checkSheetTable(m, t) {
  if (m.categories.length === 0) return null;
  const sums = totals(m);
  return {
    title: m.sheetTitle.trim() || t('tab_checksheet'),
    columns: [
      { label: t('category'), type: 'text' },
      ...m.columns.map((c, i) => ({ label: c.name.trim() || t('unnamedColumn', { n: i + 1 }), type: /** @type {const} */ ('numeric') })),
      { label: t('total'), type: 'numeric' },
    ],
    rows: [
      ...m.categories.map((r, i) => [
        r.name.trim() || t('unnamedCategory', { n: i + 1 }),
        ...m.columns.map((c) => countOf(m, r.id, c.id)),
        sums.rows[r.id],
      ]),
      [t('total'), ...m.columns.map((c) => sums.columns[c.id]), sums.grand],
    ],
  };
}

/**
 * The table of the visible tab as rows with a header, for the file export.
 * @param {Model} m @param {Translate} t @returns {(string|number|null)[][]|null}
 */
export function toRows(m, t) {
  const table = m.tab === 'plan' ? planTable(m, t) : checkSheetTable(m, t);
  return table && [table.columns.map((c) => c.label), .../** @type {(string|number|null)[][]} */ (table.rows)];
}

/**
 * Content and totals for the JSON export.
 * @param {Model} m @returns {object}
 */
export function toTree(m) {
  const { items, sheetTitle, categories, columns, counts } = m;
  return JSON.parse(JSON.stringify({ items, sheetTitle, categories, columns, counts, totals: totals(m) }));
}
