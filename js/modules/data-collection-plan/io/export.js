/**
 * D.Mike — Data collection plan: exports.
 *
 * The plan as a table, the visible tab as rows, the content with its totals as
 * a tree. Pure; `t` is the translator of the module.
 */
import { totals } from '../domain/tally.js';
import { checkSheetTable } from '../domain/tables.js';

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
