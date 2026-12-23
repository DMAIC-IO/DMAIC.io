/**
 * D.Mike — Benefit tracking: exports.
 *
 * The lines with the totals of both kinds as a table, the content with its
 * summary as a tree. Numbers stay numbers, a missing entry is empty. Pure;
 * `t` is the translator of the module.
 */
import { summarize } from '../domain/summary.js';

/**
 * @typedef {import('../domain/model.types.js').StateModel} Model
 * @typedef {import('../domain/summary.js').Totals} Totals
 * @typedef {import('../../../core/table-export/descriptor.js').TableDescriptor} TableDescriptor
 * @typedef {(key: string, params?: Record<string, any>) => string} Translate
 */

/**
 * The visible lines and total rows; null without lines.
 * @param {Model} m @param {Translate} t @returns {TableDescriptor|null}
 */
export function benefitTable(m, t) {
  if (m.benefits.length === 0) return null;
  const { lines, hard, soft } = summarize(m.benefits);
  const { currency } = m;
  /** @param {string} key @param {Totals} s @returns {(string|number|null)[][]} no row for a kind without lines */
  const total = (key, s) => (s.count === 0 ? [] : [[t(key), null, null, null, null, null, s.planned, s.realized, s.share, null]]);
  return {
    title: t('tableTitle'),
    columns: [
      { label: t('benefit'), type: 'text' },
      { label: t('kind'), type: 'text' },
      { label: t('unit'), type: 'text' },
      { label: t('exportUnitValue', { currency }), type: 'numeric' },
      { label: t('plannedQuantity'), type: 'numeric' },
      { label: t('realizedQuantity'), type: 'numeric' },
      { label: t('exportPlanned', { currency }), type: 'numeric' },
      { label: t('exportRealized', { currency }), type: 'numeric' },
      { label: t('share'), type: 'numeric' },
      { label: t('confirmedBy'), type: 'text' },
    ],
    rows: [
      ...m.benefits.map((b, i) => [
        b.name.trim() || t('unnamedBenefit', { n: i + 1 }), t(`kind_${b.kind}`), b.unit, b.unitValue, b.plannedQuantity, b.realizedQuantity,
        lines[i].planned, lines[i].realized, lines[i].share, b.confirmedBy,
      ]),
      ...total('totalHard', hard),
      ...total('totalSoft', soft),
    ],
  };
}

/**
 * The table as rows with a header for the file export.
 * @param {Model} m @param {Translate} t @returns {(string|number|null)[][]|null}
 */
export function toRows(m, t) {
  const table = benefitTable(m, t);
  return table && [table.columns.map((c) => c.label), .../** @type {(string|number|null)[][]} */ (table.rows)];
}

/**
 * Content and summary for the JSON export.
 * @param {Model} m @returns {object}
 */
export function toTree(m) {
  const { currency, benefits } = m;
  return JSON.parse(JSON.stringify({ currency, benefits, summary: summarize(benefits) }));
}
