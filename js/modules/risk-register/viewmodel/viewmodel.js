/**
 * D.Mike — Risk register: viewmodel.
 *
 * Content, commands and the assessment live in the model (domain/model.js);
 * the template binds all cells through `x-field`. Here are the texts of levels
 * and matrix cells, the hints and the button that adds a risk.
 */
import { createModule } from '../../../core/template-module.js';
import { linkable } from '../../../core/table-link/linkable.js';
import descriptor from '../module.js';
import { UiState } from './state.js';
import { barriersView } from './barriers.js';
import { deepenTasks, deepenView } from './deepen.js';
import { handoverTasks, handoverView } from './handover.js';
import { State, MAX_RISKS } from '../domain/model.js';
import { riskTable } from '../domain/tables.js';
import { toRows, toTree } from '../io/export.js';

/** @typedef {import('../domain/assessment.js').RiskResult} RiskResult */
/** @typedef {import('../domain/assessment.js').Cell} Cell */

/**
 * What `read()` of this module returns.
 *
 * @typedef {object} ApiRead
 * @property {object[]} risks  the risks in display order
 * @property {object[]} handovers  what was handed over to other modules
 * @property {import('../domain/model.js').Assessment} assessment  level per risk, matrix and numbers of the open risks
 */

export default createModule({
  descriptor,
  Model: State,
  State: UiState,
  history: true,
  asyncTasks: { ...handoverTasks, ...deepenTasks },
  /** @type {import('./state.types.js').RiskRegisterExports} */
  exports: {
    fileName: 'risk-register',
    table() { return toRows(this.model, this.t); },
    tree() { return toTree(this.model); },
  },
  view: [barriersView, handoverView, deepenView, /** @type {import('./state.types.js').RiskRegisterViewFn} */ (() => ({
    // ─── Matrix ───────────────────────────────────────────
    /** @param {Cell} cell @returns {string} */
    cellKey(cell) { return `${cell.probability}-${cell.impact}`; },
    /** @param {Cell} cell @returns {string} */
    cellLabel(cell) {
      return this.t('cellLabel', {
        probability: this.t(`rating_${cell.probability}`), impact: this.t(`rating_${cell.impact}`), level: this.t(`level_${cell.level}`), n: cell.count,
      });
    },
    /** @param {string} level @returns {string} */
    levelName(level) { return this.t(`level_${level}`); },

    // ─── Risks ────────────────────────────────────────────
    get isEmpty() { return this.model.risks.length === 0; },
    get hasRisks() { return !this.isEmpty; },
    /** Says that open risks are missing in the matrix; empty when all are rated. */
    get unratedText() { return this.assessment.unrated > 0 ? this.t('unrated', { n: this.assessment.unrated }) : ''; },
    /** @param {number} index @returns {string} */
    riskPlaceholder(index) { return this.t('unnamedRisk', { n: index + 1 }); },
    /** Read by id: the loop entry may be older than the model. @param {string} id @returns {RiskResult|undefined} */
    resultOf(id) { return this.assessment.lines.find((/** @type {RiskResult} */ l) => l.id === id); },
    /** @param {string} id @returns {string} */
    levelOf(id) { return this.resultOf(id)?.level ?? ''; },
    /** @param {string} id @returns {string} */
    levelText(id) { return this.levelOf(id) ? this.levelName(this.levelOf(id)) : '–'; },
    /** The level after the measure. @param {string} id @returns {string} */
    residualOf(id) { return this.resultOf(id)?.residual ?? ''; },
    /** @param {string} id @returns {string} */
    residualText(id) { return this.residualOf(id) ? this.levelName(this.residualOf(id)) : '–'; },
    /** @param {string} id @returns {string} where to look closer; empty when not needed */
    deepenText(id) {
      const target = this.resultOf(id)?.deepen;
      return target ? this.t(`deepen_${target}`) : '';
    },
    /** Read by id, like the level. @param {string} id @returns {boolean} */
    isClosed(id) { return this.model.risks.find((/** @type {{ id: string }} */ r) => r.id === id)?.status === 'closed'; },

    // ─── Table export and handlers ────────────────────────
    /** The risks for the table menu. */
    riskTableExport() {
      const table = linkable(riskTable(this.model, this.t), { table: 'risks', params: {} });
      return table && { ...table, linked: riskTable(this.model, this.t, true) };
    },
    get isFull() { return this.model.risks.length >= MAX_RISKS; },
    get addTitle() { return this.isFull ? this.t('maxRisks') : ''; },
    /** Append a risk and focus its name. */
    addRiskAndFocus() {
      const id = this.model.addRisk({});
      this.$nextTick(() => {
        /** @type {HTMLElement|null} */ (this.$root.querySelector(`[data-risk="${id}"] [data-field="name"]`))?.focus();
      });
    },
  }))],
});
