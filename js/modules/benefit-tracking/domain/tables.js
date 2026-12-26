/**
 * D.Mike — Benefit tracking: the tables (domain/tables.js)
 *
 * The lines with the totals of both kinds, the costs with sums and payback, the
 * bookings per month and the cautious values. Numbers stay numbers, a missing
 * entry is empty. For the exports, the table menu and linked tables; an update
 * of a linked table matches columns by `key`: keys never change. Amounts carry
 * the currency in their key, because switching it converts nothing and a linked
 * column keeps its heading. Pure; `t` is the translator of the module.
 */
import { withTotals } from '../../../core/table-export/descriptor.js';
import { summarize } from './summary.js';
import { computePayback } from './payback.js';
import { monthIndex, realizedQuantityOf } from './monthly.js';

/**
 * @typedef {import('./model.types.js').StateModel} Model
 * @typedef {import('./summary.js').Totals} Totals
 * @typedef {import('./cautious.js').Cautious} Cautious
 * @typedef {import('../../../core/table-export/descriptor.js').TableDescriptor} TableDescriptor
 * @typedef {import('../../../core/table-export/descriptor.js').TableColumn} TableColumn
 * @typedef {import('../../../core/table-link/linkable.js').TableContext} TableContext
 * @typedef {(key: string, params?: Record<string, any>) => string} Translate
 */

/** @param {string} key @param {string} label @returns {TableColumn} */
const text = (key, label) => ({ key, label, type: 'text' });
/** @param {string} key @param {string} label @returns {TableColumn} */
const numeric = (key, label) => ({ key, label, type: 'numeric' });

/** An empty text; a worksheet stores it as an empty cell. @param {string} value @param {boolean} linked @returns {string|null} */
const cell = (value, linked) => (linked ? value || null : value);

/**
 * The name of a line. The placeholder counts the position, so in a link it
 * would name another line after one before it is gone.
 * @param {{ name: string }} line @param {string} placeholder @param {boolean} linked @returns {string|null}
 */
const nameOf = (line, placeholder, linked) => line.name.trim() || (linked ? null : placeholder);

/**
 * The visible lines and total rows; null without lines.
 * @param {Model} m @param {Translate} t @param {boolean} [linked] the form a link writes @returns {TableDescriptor|null}
 */
export function benefitTable(m, t, linked = false) {
  if (m.benefits.length === 0) return null;
  const { lines, hard, soft } = summarize(m.benefits);
  const { currency } = m;
  /** @param {string} key @param {Totals} s @returns {(string|number|null)[][]} no row for a kind without lines */
  const total = (key, s) => (s.count === 0 ? [] : [[t(key), null, null, null, null, null, s.planned, s.realized, s.share, null]]);
  return {
    title: t('tableTitle'),
    rowId: ['benefit'],
    columns: [
      text('benefit', t('benefit')),
      text('kind', t('kind')),
      text('unit', t('unit')),
      numeric(`unitValue:${currency}`, t('exportUnitValue', { currency })),
      numeric('plannedQuantity', t('plannedQuantity')),
      numeric('realizedQuantity', t('realizedQuantity')),
      numeric(`planned:${currency}`, t('exportPlanned', { currency })),
      numeric(`realized:${currency}`, t('exportRealized', { currency })),
      numeric('share', t('share')),
      text('confirmedBy', t('confirmedBy')),
    ],
    ...withTotals(
      m.benefits.map((b, i) => [
        nameOf(b, t('unnamedBenefit', { n: i + 1 }), linked), t(`kind_${b.kind}`), cell(b.unit, linked), b.unitValue, b.plannedQuantity, realizedQuantityOf(b),
        lines[i].planned, lines[i].realized, lines[i].share, cell(b.confirmedBy, linked),
      ]),
      [...total('totalHard', hard), ...total('totalSoft', soft)],
    ),
  };
}

/**
 * The cost lines, the sum per kind and the payback; null without costs.
 * @param {Model} m @param {Translate} t @param {boolean} [linked] the form a link writes @returns {TableDescriptor|null}
 */
export function costTable(m, t, linked = false) {
  if (m.costs.length === 0) return null;
  const { planned, realized } = computePayback(m.benefits, m.costs);
  const { currency } = m;
  /** @param {'once'|'yearly'} kind @param {string} key @returns {(string|number|null)[][]} no row for a kind without lines */
  const total = (kind, key) => (m.costs.some((c) => c.recurrence === kind) ? [[t(key), null, planned[kind], realized[kind]]] : []);
  return {
    title: t('costs'),
    rowId: ['cost'],
    columns: [
      text('cost', t('cost')),
      text('recurrence', t('recurrence')),
      numeric(`planned:${currency}`, t('exportPlanned', { currency })),
      numeric(`actual:${currency}`, t('exportActual', { currency })),
    ],
    ...withTotals(
      m.costs.map((c, i) => [nameOf(c, t('unnamedCost', { n: i + 1 }), linked), t(`recurrence_${c.recurrence}`), c.planned, c.actual]),
      // Payback is no cost: months between amounts.
      [...total('once', 'totalOnce'), ...total('yearly', 'totalYearly'), [t('payback'), null, planned.months, realized.months]],
    ),
  };
}

/**
 * The booked months in calendar order; null without any.
 * @param {Model} m @param {Translate} t @param {string} [benefitId] only this line
 * @param {boolean} [linked] the form a link writes @returns {TableDescriptor|null}
 */
export function bookingTable(m, t, benefitId, linked = false) {
  const rows = m.benefits.flatMap((b, i) => (benefitId === undefined || b.id === benefitId
    ? [...b.bookings ?? []].sort((x, y) => monthIndex(x) - monthIndex(y)).map((k) => [
      nameOf(b, t('unnamedBenefit', { n: i + 1 }), linked), `${k.year}-${String(k.month).padStart(2, '0')}`, cell(b.unit, linked), k.quantity,
      k.quantity === null || b.unitValue === null ? null : k.quantity * b.unitValue,
    ]) : []));
  if (rows.length === 0) return null;
  return {
    title: t('bookings'),
    // The link holds the benefit, so the month is enough.
    rowId: ['month'],
    columns: [
      text('benefit', t('benefit')),
      text('month', t('month')),
      text('unit', t('unit')),
      numeric('quantity', t('quantity')),
      numeric(`amount:${m.currency}`, t('exportAmount', { currency: m.currency })),
    ],
    rows,
  };
}

/**
 * The cautious values of the lines linked to a goal, with the totals; null without a link.
 * @param {Model} m @param {Cautious} cautious @param {Translate} t @param {boolean} [linked] the form a link writes @returns {TableDescriptor|null}
 */
export function cautiousTable(m, cautious, t, linked = false) {
  const withGoal = m.benefits.map((b, i) => ({ b, i, line: cautious.lines[i] })).filter(({ b }) => (b.goal ?? null) !== null);
  if (withGoal.length === 0) return null;
  /** @param {'hard'|'soft'} kind @param {string} key @returns {(string|number|null)[][]} no row for a kind without a link */
  const total = (kind, key) => (withGoal.some(({ b }) => b.kind === kind) ? [[t(key), null, null, null, null, null, cautious[kind].amount]] : []);
  return {
    title: t('cautious'),
    columns: [
      text('benefit', t('benefit')),
      numeric('baseline', t('goalValue_baseline')),
      numeric('current', t('goalValue_current')),
      numeric('limit', t('cautiousLimit')),
      numeric('factor', t('cautiousFactor')),
      numeric('quantity', t('cautiousQuantity')),
      numeric(`amount:${m.currency}`, t('exportCautious', { currency: m.currency })),
    ],
    ...withTotals(
      withGoal.map(({ b, i, line }) => [
        nameOf(b, t('unnamedBenefit', { n: i + 1 }), linked), line.baseline, line.current, line.limit, line.factor, line.quantity, line.amount,
      ]),
      [...total('hard', 'totalHard'), ...total('soft', 'totalSoft')],
    ),
  };
}

/** What the tables can be asked for. */
export const selections = {
  /** The benefits with bookings. @param {import('../../../core/table-link/linkable.js').SelectionContext} c */
  bookings: ({ model, t }) => /** @type {Model} */ (model).benefits.flatMap((b, i) => (b.bookings?.length
    ? [{ params: { benefitId: b.id }, suffix: b.name.trim() || t('unnamedBenefit', { n: i + 1 }) }] : [])),
};

/** The linkable tables. */
export default {
  /** @param {TableContext} c */
  benefits: ({ model, t }) => benefitTable(model, t, true),
  /** @param {TableContext} c `params.benefitId`: the benefit chosen when the link was made */
  bookings: ({ model, t, params }) => bookingTable(model, t, /** @type {{ benefitId?: string }} */ (params).benefitId ?? '', true),
  /** @param {TableContext} c */
  cautious: ({ model, d, t }) => cautiousTable(model, d('cautious'), t, true),
  /** @param {TableContext} c */
  costs: ({ model, t }) => costTable(model, t, true),
};
