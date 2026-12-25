/**
 * D.Mike — FMEA: the risk list (domain/tables.js)
 *
 * Table descriptor with raw values, for the table menu and for linked tables.
 * An update of a linked table matches columns by `key`: keys never change.
 */
import { isMsr } from './rating.js';

/**
 * @typedef {import('../../../core/table-export/descriptor.js').TableDescriptor} TableDescriptor
 * @typedef {import('../../../core/table-export/descriptor.js').TableColumn} TableColumn
 * @typedef {import('../../../core/table-link/linkable.js').TableContext} TableContext
 * @typedef {(key: string, params?: object) => string} T
 */

/**
 * The number of a risk as its card shows it.
 * @param {number} i position in the list, from 0 @returns {string} "R-001"
 */
export const riskNumber = (i) => `R-${String(i + 1).padStart(3, '0')}`;

/** @param {string} key @param {string} label @returns {TableColumn} */
const text = (key, label) => ({ key, label, type: 'text' });
/** @param {string} key @param {string} label @returns {TableColumn} */
const numeric = (key, label) => ({ key, label, type: 'numeric' });

/**
 * One row per risk with RPN and action priority before the actions and after
 * all of them. FMEA-MSR has no RPN, so its two columns are missing there. The
 * texts name a row, not the number: sorting changes the number. The effect is
 * part of the name because one cause often stands there with several effects.
 * @param {import('./model.types.js').StateModel} model
 * @param {ReadonlyArray<import('./model.js').RiskRating>|null} ratings derived `riskRatings`
 * @param {T} t
 * @returns {TableDescriptor|null} `null` without risks
 */
export function riskTable(model, ratings, t) {
  if (!ratings?.length) return null;
  const withRpn = !isMsr(model);
  /** @param {string} rpnKey @param {string} apKey @returns {TableColumn[]} */
  const pair = (rpnKey, apKey) => [...(withRpn ? [numeric(rpnKey, t(rpnKey))] : []), text(apKey, t(apKey))];
  return {
    title: t('riskTableTitle'),
    rowId: ['step', 'failureMode', 'effect', 'cause'],
    columns: [
      text('number', t('riskNumber')), text('step', t('step')), text('failureMode', t('failureMode')),
      text('effect', t('effect')), text('cause', t('cause')),
      ...pair('rpnBefore', 'apBefore'), ...pair('rpnAfter', 'apAfter'),
    ],
    rows: model.risks.map((risk, i) => {
      const { rpn, ap, projRpn, projAp } = ratings[i];
      return [
        riskNumber(i), risk.step || null, risk.failureMode || null, risk.effect || null, risk.cause || null,
        ...(withRpn ? [rpn || null] : []), ap, ...(withRpn ? [projRpn || null] : []), projAp,
      ];
    }),
  };
}

/** The linkable tables. Structure, actions and scales are input. */
export default {
  /** @param {TableContext} c */
  risks: ({ model, d, t }) => riskTable(model, d('riskRatings'), t),
};
