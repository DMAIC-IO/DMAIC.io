/**
 * D.Mike — Benefit tracking: exports.
 *
 * The lines with the totals of both kinds as a table, the costs with sums and
 * payback as another, the bookings per month and the cautious values as two more, the content with its results as a tree. Numbers stay numbers, a missing entry is empty. Pure;
 * `t` is the translator of the module.
 */
import { summarize } from '../domain/summary.js';
import { computePayback } from '../domain/payback.js';
import { monthIndex, monthlyResults, realizedQuantityOf } from '../domain/monthly.js';

/**
 * @typedef {import('../domain/model.types.js').StateModel} Model
 * @typedef {import('../domain/summary.js').Totals} Totals
 * @typedef {import('../domain/cautious.js').Cautious} Cautious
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
        b.name.trim() || t('unnamedBenefit', { n: i + 1 }), t(`kind_${b.kind}`), b.unit, b.unitValue, b.plannedQuantity, realizedQuantityOf(b),
        lines[i].planned, lines[i].realized, lines[i].share, b.confirmedBy,
      ]),
      ...total('totalHard', hard),
      ...total('totalSoft', soft),
    ],
  };
}

/**
 * The cost lines, the sum per kind and the payback; null without costs.
 * @param {Model} m @param {Translate} t @returns {TableDescriptor|null}
 */
export function costTable(m, t) {
  if (m.costs.length === 0) return null;
  const { planned, realized } = computePayback(m.benefits, m.costs);
  const { currency } = m;
  /** @param {'once'|'yearly'} kind @param {string} key @returns {(string|number|null)[][]} no row for a kind without lines */
  const total = (kind, key) => (m.costs.some((c) => c.recurrence === kind) ? [[t(key), null, planned[kind], realized[kind]]] : []);
  return {
    title: t('costs'),
    columns: [
      { label: t('cost'), type: 'text' },
      { label: t('recurrence'), type: 'text' },
      { label: t('exportPlanned', { currency }), type: 'numeric' },
      { label: t('exportActual', { currency }), type: 'numeric' },
    ],
    rows: [
      ...m.costs.map((c, i) => [c.name.trim() || t('unnamedCost', { n: i + 1 }), t(`recurrence_${c.recurrence}`), c.planned, c.actual]),
      ...total('once', 'totalOnce'),
      ...total('yearly', 'totalYearly'),
      [t('payback'), null, planned.months, realized.months],
    ],
  };
}

/**
 * The booked months in calendar order; null without any.
 * @param {Model} m @param {Translate} t @param {string} [benefitId] only this line @returns {TableDescriptor|null}
 */
export function bookingTable(m, t, benefitId) {
  const rows = m.benefits.flatMap((b, i) => (benefitId === undefined || b.id === benefitId
    ? [...b.bookings ?? []].sort((x, y) => monthIndex(x) - monthIndex(y)).map((k) => [
      b.name.trim() || t('unnamedBenefit', { n: i + 1 }), `${k.year}-${String(k.month).padStart(2, '0')}`, b.unit, k.quantity,
      k.quantity === null || b.unitValue === null ? null : k.quantity * b.unitValue,
    ]) : []));
  if (rows.length === 0) return null;
  return {
    title: t('bookings'),
    columns: [
      { label: t('benefit'), type: 'text' },
      { label: t('month'), type: 'text' },
      { label: t('unit'), type: 'text' },
      { label: t('quantity'), type: 'numeric' },
      { label: t('exportAmount', { currency: m.currency }), type: 'numeric' },
    ],
    rows,
  };
}

/**
 * The cautious values of the lines linked to a goal, with the totals; null without a link.
 * @param {Model} m @param {Cautious} cautious @param {Translate} t @returns {TableDescriptor|null}
 */
export function cautiousTable(m, cautious, t) {
  const linked = m.benefits.map((b, i) => ({ b, i, line: cautious.lines[i] })).filter(({ b }) => (b.goal ?? null) !== null);
  if (linked.length === 0) return null;
  /** @param {'hard'|'soft'} kind @param {string} key @returns {(string|number|null)[][]} no row for a kind without a link */
  const total = (kind, key) => (linked.some(({ b }) => b.kind === kind) ? [[t(key), null, null, null, null, null, cautious[kind].amount]] : []);
  return {
    title: t('cautious'),
    columns: [
      { label: t('benefit'), type: 'text' },
      { label: t('goalValue_baseline'), type: 'numeric' },
      { label: t('goalValue_current'), type: 'numeric' },
      { label: t('cautiousLimit'), type: 'numeric' },
      { label: t('cautiousFactor'), type: 'numeric' },
      { label: t('cautiousQuantity'), type: 'numeric' },
      { label: t('exportCautious', { currency: m.currency }), type: 'numeric' },
    ],
    rows: [
      ...linked.map(({ b, i, line }) => [
        b.name.trim() || t('unnamedBenefit', { n: i + 1 }), line.baseline, line.current, line.limit, line.factor, line.quantity, line.amount,
      ]),
      ...total('hard', 'totalHard'),
      ...total('soft', 'totalSoft'),
    ],
  };
}

/** A table as rows with a header; null without one. @param {TableDescriptor|null} table @returns {(string|number|null)[][]|null} */
const withHeader = (table) => table && [table.columns.map((c) => c.label), .../** @type {(string|number|null)[][]} */ (table.rows)];

/**
 * The benefits as rows with a header for the CSV export.
 * @param {Model} m @param {Translate} t @returns {(string|number|null)[][]|null}
 */
export function toRows(m, t) { return withHeader(benefitTable(m, t)); }

/**
 * Benefits, bookings, cautious values and costs as one sheet each; null without any line.
 * @param {Model} m @param {Cautious} cautious @param {Translate} t @returns {Record<string, (string|number|null)[][]>|null}
 */
export function toSheets(m, cautious, t) {
  /** @type {Record<string, (string|number|null)[][]>} */
  const sheets = {};
  for (const table of [benefitTable(m, t), bookingTable(m, t), cautiousTable(m, cautious, t), costTable(m, t)]) {
    const rows = withHeader(table);
    if (table && rows) sheets[table.title ?? ''] = rows;
  }
  return Object.keys(sheets).length > 0 ? sheets : null;
}

/**
 * Content and results for the JSON export.
 * @param {Model} m @param {Cautious} cautious @returns {object}
 */
export function toTree(m, cautious) {
  const { currency, benefits, costs } = m;
  return JSON.parse(JSON.stringify({
    currency, benefits, costs, summary: summarize(benefits), payback: computePayback(benefits, costs), monthly: monthlyResults(benefits), cautious,
  }));
}
