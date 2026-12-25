/**
 * D.Mike — Benefit tracking: viewmodel.
 *
 * Content, commands and totals live in the model (domain/model.js); the
 * template binds all cells through `x-field`. Here are the shown amounts, the
 * messages about missing entries, the payback and the buttons that add a line.
 */
import { createModule } from '../../../core/template-module.js';
import { formatCurrency, formatNumber, formatPercent } from '../../../core/number-format.js';
import descriptor from '../module.js';
import { UiState } from './state.js';
import { chartersView } from './charters.js';
import { bookingsView } from './bookings.js';
import { cautiousView } from './cautious.js';
import { State, MAX_BENEFITS, MAX_COSTS } from '../domain/model.js';
import { benefitTable, costTable } from '../domain/tables.js';
import { toRows, toSheets, toTree } from '../io/export.js';
import { menuTable } from './table-menu.js';

/** Shown where a value does not exist. */
const NONE = '–';

/** @typedef {import('../domain/summary.js').Totals} Totals */
/** @typedef {import('../domain/summary.js').LineResult} LineResult */
/** @typedef {'hard'|'soft'} Kind */
/** @typedef {'planned'|'realized'} Side */

/**
 * What `read()` of this module returns.
 *
 * @typedef {object} ApiRead
 * @property {'EUR'|'USD'} currency  the currency of all amounts
 * @property {object[]} benefits  the benefits in display order
 * @property {object[]} costs  the project costs in display order
 * @property {import('../domain/model.js').Summary} summary  amounts per line and totals per kind
 * @property {import('../domain/model.js').Payback} payback  costs and months until they are recovered
 * @property {import('../domain/model.js').MonthlyResult[]} monthly  what the bookings per month give, per line with a booked quantity
 * @property {import('../domain/model.js').Cautious} cautious  the realised benefit at the unfavourable limit of the confidence interval
 */

export default createModule({
  descriptor,
  Model: State,
  State: UiState,
  history: true,
  /** @type {import('./state.types.js').BenefitTrackingExports} */
  exports: {
    fileName: 'benefit-tracking',
    table() { return toRows(this.model, this.t); },
    tables() { return toSheets(this.model, this.cautious, this.t); },
    tree() { return toTree(this.model, this.cautious); },
  },
  view: [chartersView, bookingsView, cautiousView, /** @type {import('./state.types.js').BenefitTrackingViewFn} */ ((ctx) => ({
    /** @param {number|null} value @returns {string} */
    money(value) { return value === null ? NONE : formatCurrency(value, this.model.currency, ctx.i18n.getLanguage()); },
    /** @param {number|null} share @returns {string} */
    percent(share) { return share === null ? NONE : formatPercent(share, ctx.i18n.getLanguage(), 1); },

    // ─── Key figures and messages ─────────────────────────
    get isEmpty() { return this.model.benefits.length === 0; },
    get hasBenefits() { return !this.isEmpty; },
    get incompleteCount() { return this.summary.hard.incomplete + this.summary.soft.incomplete; },
    get unvaluedCount() { return this.summary.hard.unvalued + this.summary.soft.unvalued; },
    /** Says that the totals miss something; empty when every line is complete. */
    get incompleteText() { return this.incompleteCount > 0 ? this.t('incomplete', { n: this.incompleteCount }) : ''; },
    get unvaluedText() { return this.unvaluedCount > 0 ? this.t('unvalued', { n: this.unvaluedCount }) : ''; },

    // ─── Lines ────────────────────────────────────────────
    /** @param {number} index @returns {string} */
    benefitPlaceholder(index) { return this.t('unnamedBenefit', { n: index + 1 }); },
    /** Read by id: the loop entry may be older than the model. @param {string} id @returns {LineResult|undefined} */
    lineOf(id) { return this.summary.lines.find((/** @type {LineResult} */ l) => l.id === id); },
    /** @param {string} id @returns {string} */
    plannedText(id) { return this.money(this.lineOf(id)?.planned ?? null); },
    /** @param {string} id @returns {string} */
    realizedText(id) { return this.money(this.lineOf(id)?.realized ?? null); },
    /** @param {string} id @returns {string} */
    shareText(id) { return this.percent(this.lineOf(id)?.share ?? null); },

    // ─── Totals ───────────────────────────────────────────
    /** A kind without lines has no total row. */
    get hasHard() { return this.summary.hard.count > 0; },
    get hasSoft() { return this.summary.soft.count > 0; },
    /** @param {Kind} kind @returns {string} */
    totalPlanned(kind) { return this.money(this.summary[kind].planned); },
    /** @param {Kind} kind @returns {string} */
    totalRealized(kind) { return this.money(this.summary[kind].realized); },
    /** @param {Kind} kind @returns {string} */
    totalShare(kind) { return this.percent(this.summary[kind].share); },

    // ─── Costs and payback ────────────────────────────────
    get hasCosts() { return this.model.costs.length > 0; },
    /** @param {number} index @returns {string} */
    costPlaceholder(index) { return this.t('unnamedCost', { n: index + 1 }); },
    /** A kind of cost without lines has no total row. @param {'once'|'yearly'} recurrence @returns {boolean} */
    hasCostKind(recurrence) { return this.model.costs.some((/** @type {{ recurrence: string }} */ c) => c.recurrence === recurrence); },
    /** @param {Side} side @param {'once'|'yearly'} recurrence @returns {string} */
    costTotal(side, recurrence) { return this.money(this.payback[side][recurrence]); },
    /** @param {Side} side @returns {string} */
    paybackText(side) {
      const { months } = this.payback[side];
      return months === null ? NONE : formatNumber(months, ctx.i18n.getLanguage(), { decimals: 1 });
    },
    /** Why a side has no payback; stands as long as the reason does. */
    get paybackReasons() {
      if (!this.hasCosts) return [];
      return /** @type {Side[]} */ (['planned', 'realized']).filter((side) => this.payback[side].status !== 'ok')
        .map((side) => ({ side, text: `${this.t(`paybackSide_${side}`)}: ${this.t(`paybackReason_${this.payback[side].status}`)}` }));
    },

    // ─── Table export and handlers ────────────────────────
    /** The lines and totals for the table menu. */
    benefitTableExport() { return menuTable((linked) => benefitTable(this.model, this.t, linked), { table: 'benefits', params: {} }); },
    /** The costs with sums and payback for the table menu. */
    costTableExport() { return menuTable((linked) => costTable(this.model, this.t, linked), { table: 'costs', params: {} }); },
    get isFull() { return this.model.benefits.length >= MAX_BENEFITS; },
    get addTitle() { return this.isFull ? this.t('maxBenefits') : ''; },
    get isCostsFull() { return this.model.costs.length >= MAX_COSTS; },
    get addCostTitle() { return this.isCostsFull ? this.t('maxCosts') : ''; },
    /** Focus a field of a line once it is drawn. @param {string} selector @param {string} field */
    focusField(selector, field) {
      this.$nextTick(() => {
        /** @type {HTMLElement|null} */ (this.$root.querySelector(`${selector} [data-field="${field}"]`))?.focus();
      });
    },
    /** Append a line and focus its name. */
    addBenefitAndFocus() { this.focusField(`[data-benefit="${this.model.addBenefit({})}"]`, 'name'); },
    /** Append a cost line and focus its name. */
    addCostAndFocus() { this.focusField(`[data-cost="${this.model.addCost({})}"]`, 'name'); },
  }))],
});
