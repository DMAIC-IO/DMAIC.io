/**
 * D.Mike — Solution selection: viewmodel.
 *
 * Content, commands and results live in the model (domain/model.js); the
 * template binds names, kinds and weights through `x-field` and the rating
 * buttons through `x-command`. Here are the texts of the matrix, the state of
 * its cells and the handlers of the score inputs.
 */
import { createModule } from '../../../core/template-module.js';
import { clearRejection, markRejection } from '../../../core/param-input.js';
import { linkable } from '../../../core/table-link/linkable.js';
import descriptor from '../module.js';
import { UiState } from './state.js';
import { handoverTasks, handoverView } from './handover.js';
import { importsView } from './imports.js';
import { criterionReorder, alternativeReorder } from '../interaction/reorder.js';
import { State, MAX_ALTERNATIVES, MAX_CRITERIA } from '../domain/model.js';
import { cellKey, pughKey } from '../domain/keys.js';
import { displayName } from '../domain/names.js';
import { sensitivityTable } from '../domain/tables.js';
import { matrixTable, toRows, toTree } from '../io/export.js';

/** Shown where a value does not exist. */
const NONE = '–';

/** The signs of the Pugh matrix, best first. */
const SIGNS = Object.freeze([
  { value: 1, sign: '+', label: 'better' },
  { value: 0, sign: '0', label: 'equal' },
  { value: -1, sign: '−', label: 'worse' },
]);

/** The two answers to a must criterion. */
const CHECKS = Object.freeze(['met', 'failed']);

/**
 * What `read()` of this module returns.
 *
 * @typedef {object} ApiRead
 * @property {'pugh'|'weighted'} method  the active method; it selects the valid result
 * @property {object[]} criteria  the criteria in display order
 * @property {object[]} alternatives  the solutions in display order
 * @property {string|null} datumId  id of the reference of the Pugh matrix
 * @property {Record<string, string>} mustChecks  must checks per solution and criterion
 * @property {Record<string, number>} pughRatings  ratings per reference, solution and criterion
 * @property {Record<string, number>} scores  points per solution and criterion
 * @property {object} decision  the choice of the team and its reason
 * @property {import('../domain/model.js').Evaluation} result  state, values and rank of every solution
 * @property {import('../domain/model.js').SensitivityRow[]|null} sensitivity  nearest weight changes that change the leader
 */

/** @typedef {import('../domain/results.js').Entry} Entry */
/** @typedef {import('../domain/sensitivity.js').Flip} Flip */

export default createModule({
  descriptor,
  Model: State,
  State: UiState,
  history: true,
  gestures: [criterionReorder, alternativeReorder],
  asyncTasks: handoverTasks,
  /** @type {import('./state.types.js').SolutionSelectionExports} */
  exports: {
    fileName: 'solution-selection',
    table() { return toRows(this.model, this.t); },
    tree() { return toTree(this.model); },
  },
  view: [importsView, handoverView, /** @type {import('./state.types.js').SolutionSelectionViewFn} */ ((ctx) => {
    /**
     * The score being typed: the value before the first key, the last one
     * written, and whether the text in the field is refused.
     * @type {{ before: number|null, written: number|null, refused: boolean }|null}
     */
    let typing = null;
    return {
      // ─── Method and names ─────────────────────────────────
      get methods() { return ['pugh', 'weighted']; },
      get signs() { return SIGNS; },
      get checks() { return CHECKS; },
      /** @param {string} method @returns {string} */
      tabClass(method) { return this.model.method === method ? 'dmike-tab--active' : ''; },
      get isPugh() { return this.model.method === 'pugh'; },
      get isWeighted() { return this.model.method === 'weighted'; },
      get isEmpty() { return this.model.criteria.length === 0 && this.model.alternatives.length === 0; },
      /** @param {number} index @returns {string} */
      alternativePlaceholder(index) { return this.t('unnamedAlternative', { n: index + 1 }); },
      /** @param {number} index @returns {string} */
      criterionPlaceholder(index) { return this.t('unnamedCriterion', { n: index + 1 }); },
      /** @param {string} id @returns {string} name or placeholder */
      alternativeText(id) {
        return displayName(this.model.alternatives, id, (n) => this.alternativePlaceholder(n - 1));
      },
      /** @param {string} id @returns {string} name or placeholder */
      criterionText(id) {
        return displayName(this.model.criteria, id, (n) => this.criterionPlaceholder(n - 1));
      },
      /** @param {string[]} ids @returns {string} */
      alternativeNames(ids) { return ids.map((id) => this.alternativeText(id)).join(', '); },

      // ─── Key figures and message ──────────────────────────
      get excludedCount() { return this.result.entries.filter((/** @type {Entry} */ e) => e.state === 'excluded').length; },
      get leaderText() { return this.alternativeNames(this.result.leaderIds) || NONE; },
      /** Why there is no ranking, or how far it can be trusted; empty when complete. */
      get message() {
        if (this.isEmpty) return '';
        const { reason, entries, incompleteCount } = this.result;
        if (reason !== null) return this.t(`reasons.${reason}`);
        if (incompleteCount > 0) return this.t('provisional', { n: incompleteCount });
        return entries.filter((/** @type {Entry} */ e) => e.state === 'ranked').length === 1 ? this.t('soleSurvivor') : '';
      },
      /** One line per excluded solution with the must criteria it fails. @returns {{ id: string, text: string }[]} */
      get exclusions() {
        return this.result.entries.filter((/** @type {Entry} */ e) => e.state === 'excluded').map((/** @type {Entry} */ e) => ({
          id: e.id,
          text: this.t('exclusionText', {
            name: this.alternativeText(e.id),
            criteria: e.failedIds.map((id) => this.criterionText(id)).join(', '),
          }),
        }));
      },

      // ─── Matrix ───────────────────────────────────────────
      /** @param {string} id @returns {Entry|undefined} */
      entryOf(id) { return this.result.entries.find((/** @type {Entry} */ e) => e.id === id); },
      /** @param {string} alternativeId @returns {string} */
      columnClass(alternativeId) {
        return this.entryOf(alternativeId)?.state === 'excluded' ? 'solution-selection__col--excluded' : '';
      },
      /** Class of a solution head: excluded, dragged or marked as target. @param {string} id @param {number} index @returns {string} */
      headClass(id, index) { return `${this.columnClass(id)} ${this.dropClass('alternatives', 'solution-selection__alternative', id, index)}`; },
      /** @param {string} id @param {number} index @returns {string} */
      rowClass(id, index) { return this.dropClass('criteria', 'solution-selection__row', id, index); },
      /**
       * Preview of a gesture: the dragged element pale, at the target a mark on
       * the side where it lands.
       * @param {'criteria'|'alternatives'} group @param {string} base @param {string} id @param {number} index @returns {string}
       */
      dropClass(group, base, id, index) {
        const p = this.state.dropPreview;
        if (!p || p.group !== group) return '';
        if (p.id === id) return `${base}--dragging`;
        if (p.index !== index) return '';
        const from = this.model[group].findIndex((/** @type {{ id: string }} */ x) => x.id === p.id);
        return from < index ? `${base}--drop-after` : `${base}--drop-before`;
      },
      /** @param {string} criterionId @returns {boolean} */
      isMust(criterionId) {
        return this.model.criteria.find((/** @type {{ id: string }} */ c) => c.id === criterionId)?.kind === 'must';
      },
      /** @param {string} alternativeId @returns {boolean} */
      isDatum(alternativeId) { return this.model.datumId === alternativeId; },
      /** @param {string} alternativeId @returns {boolean} marks the reference column of the Pugh matrix */
      showsDatum(alternativeId) { return this.isPugh && this.isDatum(alternativeId); },
      /** @param {string} alternativeId @param {string} criterionId @returns {'check'|'datum'|'sign'|'score'} */
      cellKind(alternativeId, criterionId) {
        if (this.isMust(criterionId)) return 'check';
        if (this.isWeighted) return 'score';
        return this.isDatum(alternativeId) ? 'datum' : 'sign';
      },
      /** @param {string} alternativeId @param {string} criterionId @returns {string} */
      cellKeyOf(alternativeId, criterionId) { return cellKey(alternativeId, criterionId); },
      /** @param {string} alternativeId @param {string} criterionId @returns {string} */
      cellLabel(alternativeId, criterionId) {
        return this.t('cellLabel', { alternative: this.alternativeText(alternativeId), criterion: this.criterionText(criterionId) });
      },
      /** @param {string} alternativeId @param {string} criterionId @param {number} value @returns {boolean} */
      isRated(alternativeId, criterionId, value) {
        return this.model.pughRatings[pughKey(this.model.datumId ?? '', alternativeId, criterionId)] === value;
      },
      /** @param {string} alternativeId @param {string} criterionId @param {number} value @returns {string} */
      ratingPressed(alternativeId, criterionId, value) { return String(this.isRated(alternativeId, criterionId, value)); },
      /** The value a rating button writes; the active one clears. @param {string} alternativeId @param {string} criterionId @param {number} value @returns {string} */
      ratingArg(alternativeId, criterionId, value) { return this.isRated(alternativeId, criterionId, value) ? '' : String(value); },
      /** @param {string} alternativeId @param {string} criterionId @param {string} value @returns {boolean} */
      isChecked(alternativeId, criterionId, value) { return this.model.mustChecks[cellKey(alternativeId, criterionId)] === value; },
      /** @param {string} alternativeId @param {string} criterionId @param {string} value @returns {string} */
      checkPressed(alternativeId, criterionId, value) { return String(this.isChecked(alternativeId, criterionId, value)); },
      /** The value a check button writes; the active one clears. @param {string} alternativeId @param {string} criterionId @param {string} value @returns {string} */
      checkArg(alternativeId, criterionId, value) { return this.isChecked(alternativeId, criterionId, value) ? '' : value; },
      /** @param {string} alternativeId @param {string} criterionId @returns {string} */
      scoreText(alternativeId, criterionId) { return String(this.model.scores[cellKey(alternativeId, criterionId)] ?? ''); },

      // ─── Result rows ──────────────────────────────────────
      /** @param {string} id @returns {string} better / equal / worse */
      countsText(id) {
        const p = this.entryOf(id)?.pugh;
        return p && !this.isDatum(id) ? `${p.plus} / ${p.same} / ${p.minus}` : NONE;
      },
      /** @param {string} id @returns {string} */
      netText(id) {
        const p = this.entryOf(id)?.pugh;
        return p ? this.num(p.net, 0) : NONE;
      },
      /** @param {string} id @returns {string} */
      weightedNetText(id) {
        const p = this.entryOf(id)?.pugh;
        return p ? this.num(p.weightedNet, 0) : NONE;
      },
      /** @param {string} id @returns {string} */
      sumText(id) {
        const w = this.entryOf(id)?.weighted;
        return w ? this.num(w.sum, 0) : NONE;
      },
      /** @param {string} id @returns {string} */
      shareText(id) {
        const w = this.entryOf(id)?.weighted;
        return w ? `${this.num(w.share * 100, 1)} %` : NONE;
      },
      /** @param {string} id @returns {string} rank, or why the solution has none */
      rankText(id) {
        const e = this.entryOf(id);
        if (e?.state === 'excluded') return this.t('excluded');
        if (e?.state === 'incomplete') return this.t('missingRatings', { n: e.missing });
        return e?.rank ? String(e.rank) : NONE;
      },
      /** @param {string} id @returns {string} */
      rankClass(id) { return this.entryOf(id)?.rank === 1 ? 'solution-selection__rank--first' : ''; },

      // ─── Weight sensitivity ───────────────────────────────
      get sensitivityRows() { return this.sensitivity ?? []; },
      get hasSensitivity() { return this.sensitivityRows.length > 0; },
      get sensitivitySummary() {
        const n = this.sensitivityRows.filter((/** @type {{ lower: Flip|null, higher: Flip|null }} */ r) => r.lower || r.higher).length;
        return n === 0 ? this.t('sensitivityStable') : this.t('sensitivityDepends', { n });
      },
      /** @param {Flip|null} flip @returns {string} */
      flipText(flip) { return flip ? this.t('flipText', { weight: flip.weight, leaders: this.alternativeNames(flip.leaderIds) }) : NONE; },

      // ─── Table export ─────────────────────────────────────
      /** The matrix for the table menu. */
      matrixTableExport() { return matrixTable(this.model, this.t); },
      /** The table for the table menu and for linked tables; null without a result. */
      sensitivityTableExport() { return linkable(sensitivityTable(this.model, this.t), { table: 'sensitivity', params: {} }); },

      // ─── Handlers ─────────────────────────────────────────
      get criteriaFull() { return this.model.criteria.length >= MAX_CRITERIA; },
      get alternativesFull() { return this.model.alternatives.length >= MAX_ALTERNATIVES; },
      get addCriterionTitle() { return this.t(this.criteriaFull ? 'maxCriteria' : 'addCriterion'); },
      get addAlternativeTitle() { return this.t(this.alternativesFull ? 'maxAlternatives' : 'addAlternative'); },
      /** @param {string} selector focus after the next rendering */
      focusLater(selector) {
        this.$nextTick(() => { /** @type {HTMLElement|null} */ (this.$root.querySelector(selector))?.focus(); });
      },
      /** Append a criterion and focus its name. */
      addCriterionAndFocus() {
        const id = this.model.addCriterion({});
        this.focusLater(`[data-criterion-name="${id}"]`);
      },
      /** Append a solution and focus its name. */
      addAlternativeAndFocus() {
        const id = this.model.addAlternative({});
        this.focusLater(`[data-alternative-name="${id}"]`);
      },
      /** @param {Event} event the reference select changed */
      datumChanged(event) {
        this.model.setDatum({ alternativeId: /** @type {HTMLSelectElement} */ (event.target).value });
      },
      /** @param {HTMLInputElement} el @returns {number|null} the stored score of the field */
      storedScore(el) { return this.model.scores[cellKey(el.dataset.alternativeId ?? '', el.dataset.criterionId ?? '')] ?? null; },
      /** @param {HTMLInputElement} el @param {number|null} value */
      writeScore(el, value) {
        this.model.setScore({ alternativeId: el.dataset.alternativeId ?? '', criterionId: el.dataset.criterionId ?? '', value });
      },
      /** Write a valid score, reject anything else at the field. @param {Event} event */
      scoreInput(event) {
        const el = /** @type {HTMLInputElement} */ (event.target);
        const stored = this.storedScore(el);
        typing ??= { before: stored, written: stored, refused: false };
        const raw = el.value.trim();
        // Digits only: "1," read as 1 would redraw the field without the comma,
        // and the next key would turn "1,0" into 10.
        const value = raw === '' ? null : Number(raw);
        const valid = value === null || (/^\d+$/.test(raw) && value >= 1 && value <= 10);
        typing.refused = !valid;
        if (!valid) {
          const text = this.t('scoreRejected');
          markRejection(el, text);
          ctx.notify(text, 'warning');
          return;
        }
        clearRejection(el);
        this.writeScore(el, value);
        typing.written = value;
      },
      /**
       * End of an input: a refused one gives back the score from before typing,
       * unless someone else has written meanwhile (undo, agent).
       * @param {Event} event
       */
      scoreCommit(event) {
        const el = /** @type {HTMLInputElement} */ (event.target);
        if (typing?.refused && typing.before !== typing.written && this.storedScore(el) === typing.written) {
          this.writeScore(el, typing.before);
        }
        typing = null;
        el.value = String(this.storedScore(el) ?? '');
      },
      /** Leaving the field also drops the mark of a rejection. @param {Event} event */
      scoreBlur(event) {
        this.scoreCommit(event);
        clearRejection(/** @type {HTMLInputElement} */ (event.target));
      },
    };
  })],
});
