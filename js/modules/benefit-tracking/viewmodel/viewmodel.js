/**
 * D.Mike — Benefit tracking: viewmodel.
 *
 * Content, commands and totals live in the model (domain/model.js); the
 * template binds all cells through `x-field`. Here are the shown amounts, the
 * messages about missing entries and the button that adds a line.
 */
import { createModule } from '../../../core/template-module.js';
import { formatCurrency, formatPercent } from '../../../core/number-format.js';
import descriptor from '../module.js';
import { UiState } from './state.js';
import { chartersView } from './charters.js';
import { State, MAX_BENEFITS } from '../domain/model.js';
import { benefitTable, toRows, toTree } from '../io/export.js';

/** Shown where a value does not exist. */
const NONE = '–';

/** @typedef {import('../domain/summary.js').Totals} Totals */
/** @typedef {import('../domain/summary.js').LineResult} LineResult */
/** @typedef {'hard'|'soft'} Kind */

/**
 * What `read()` of this module returns.
 *
 * @typedef {object} ApiRead
 * @property {'EUR'|'USD'} currency  the currency of all amounts
 * @property {object[]} benefits  the benefits in display order
 * @property {import('../domain/model.js').Summary} summary  amounts per line and totals per kind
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
    tree() { return toTree(this.model); },
  },
  view: [chartersView, /** @type {import('./state.types.js').BenefitTrackingViewFn} */ ((ctx) => ({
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

    // ─── Table export and handlers ────────────────────────
    /** The lines and totals for the table menu. */
    benefitTableExport() { return benefitTable(this.model, this.t); },
    get isFull() { return this.model.benefits.length >= MAX_BENEFITS; },
    get addTitle() { return this.isFull ? this.t('maxBenefits') : ''; },
    /** Append a line and focus its name. */
    addBenefitAndFocus() {
      const id = this.model.addBenefit({});
      this.$nextTick(() => {
        /** @type {HTMLElement|null} */ (this.$root.querySelector(`[data-benefit="${id}"] [data-field="name"]`))?.focus();
      });
    },
  }))],
});
