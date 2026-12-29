/**
 * D.Mike — Data collection plan: viewmodel.
 *
 * Content, commands and totals live in the model (domain/model.js); the
 * template binds texts and choices through `x-field` and the mark buttons
 * through `x-command`. Here are the texts of the check sheet and the handlers
 * of the number inputs.
 */
import { createModule } from '../../../core/template-module.js';
import { linkable } from '../../../core/table-link/linkable.js';
import { clearRejection, markRejection } from '../../../core/param-input.js';
import descriptor from '../module.js';
import { UiState } from './state.js';
import { handoverTasks, handoverView } from './handover.js';
import { categoryReorder, itemReorder } from '../interaction/reorder.js';
import { State, MAX_CATEGORIES, MAX_COLUMNS, MAX_COUNT, MAX_ITEMS } from '../domain/model.js';
import { bundles, cellKey, countOf } from '../domain/tally.js';
import { checkSheetTable } from '../domain/tables.js';
import { planTable, toRows, toTree } from '../io/export.js';

/**
 * What `read()` of this module returns.
 *
 * @typedef {object} ApiRead
 * @property {object[]} items  the rows of the plan in display order
 * @property {string} sheetTitle  what the check sheet counts
 * @property {object[]} categories  the categories in display order
 * @property {object[]} columns  the columns of the check sheet
 * @property {Record<string, number>} counts  marks per category and column; no entry means none
 * @property {'plan'|'checksheet'} tab  the visible tab
 * @property {import('../domain/model.js').Totals} totals  marks per category, per column and overall
 * @property {import('../domain/model.js').HandoverProblem|null} handoverProblem  why the check sheet cannot be handed over yet
 */

export default createModule({
  descriptor,
  Model: State,
  State: UiState,
  history: true,
  gestures: [itemReorder, categoryReorder],
  asyncTasks: handoverTasks,
  /** @type {import('./state.types.js').DataCollectionPlanExports} */
  exports: {
    fileName: 'data-collection-plan',
    table() { return toRows(this.model, this.t); },
    tree() { return toTree(this.model); },
  },
  view: [handoverView, /** @type {import('./state.types.js').DataCollectionPlanViewFn} */ ((ctx) => {
    /**
     * The count being typed: the value before the first key, the last one
     * written, and whether the text in the field is refused.
     * @type {{ before: number, written: number, refused: boolean }|null}
     */
    let typing = null;
    return {
      // ─── Tabs ─────────────────────────────────────────────
      get tabs() { return ['plan', 'checksheet']; },
      /** @param {string} tab @returns {string} */
      tabClass(tab) { return this.model.tab === tab ? 'dmike-tab--active' : ''; },
      get isPlan() { return this.model.tab === 'plan'; },
      get isCheckSheet() { return this.model.tab === 'checksheet'; },

      // ─── Plan ─────────────────────────────────────────────
      get dataTypes() { return ['continuous', 'discrete', 'attribute']; },
      get msaStates() { return ['open', 'checked', 'exempt']; },
      get hasNoItems() { return this.model.items.length === 0; },
      get itemsFull() { return this.model.items.length >= MAX_ITEMS; },
      get addItemTitle() { return this.t(this.itemsFull ? 'maxItems' : 'addItem'); },
      /** @param {string} id @param {number} index @returns {string} */
      itemClass(id, index) { return this.dropClass('items', id, index); },

      // ─── Check sheet ──────────────────────────────────────
      get hasNoCategories() { return this.model.categories.length === 0; },
      get categoriesFull() { return this.model.categories.length >= MAX_CATEGORIES; },
      get columnsFull() { return this.model.columns.length >= MAX_COLUMNS; },
      get isLastColumn() { return this.model.columns.length === 1; },
      get hasNoMarks() { return this.totals.grand === 0; },
      get addCategoryTitle() { return this.t(this.categoriesFull ? 'maxCategories' : 'addCategory'); },
      get addColumnTitle() { return this.t(this.columnsFull ? 'maxColumns' : 'addColumn'); },
      /** @param {string} id @param {number} index @returns {string} */
      categoryClass(id, index) { return this.dropClass('categories', id, index); },
      /** @param {number} index @returns {string} */
      categoryPlaceholder(index) { return this.t('unnamedCategory', { n: index + 1 }); },
      /** @param {number} index @returns {string} */
      columnPlaceholder(index) { return this.t('unnamedColumn', { n: index + 1 }); },
      /** @param {'categories'|'columns'} group @param {string} id @returns {string} name or placeholder */
      nameOf(group, id) {
        const items = /** @type {Array<{ id: string, name: string }>} */ (this.model[group]);
        const i = items.findIndex((x) => x.id === id);
        const placeholder = group === 'categories' ? this.categoryPlaceholder(i) : this.columnPlaceholder(i);
        return items[i]?.name.trim() || placeholder;
      },
      /** @param {string} categoryId @param {string} columnId @returns {string} */
      cellKeyOf(categoryId, columnId) { return cellKey(categoryId, columnId); },
      /** @param {string} categoryId @param {string} columnId @returns {number} */
      countAt(categoryId, columnId) { return countOf(this.model, categoryId, columnId); },
      /** @param {string} categoryId @param {string} columnId @returns {string} empty without marks */
      countText(categoryId, columnId) { return String(this.countAt(categoryId, columnId) || ''); },
      /** Sizes of the drawn bundles. @param {string} categoryId @param {string} columnId @returns {number[]} */
      bundlesAt(categoryId, columnId) { return bundles(this.countAt(categoryId, columnId)); },
      /** @param {string} categoryId @param {string} columnId @returns {boolean} no mark to take back */
      isEmptyCell(categoryId, columnId) { return this.countAt(categoryId, columnId) === 0; },
      /** @param {string} categoryId @param {string} columnId @returns {boolean} */
      isFullCell(categoryId, columnId) { return this.countAt(categoryId, columnId) >= MAX_COUNT; },
      /** @param {string} key text with `{category}`, `{column}`, `{n}` @param {string} categoryId @param {string} columnId @returns {string} */
      cellText(key, categoryId, columnId) {
        return this.t(key, {
          category: this.nameOf('categories', categoryId), column: this.nameOf('columns', columnId), n: this.countAt(categoryId, columnId),
        });
      },
      /** @param {string} id @returns {string} */
      rowTotalText(id) { return this.num(this.totals.rows[id] ?? 0, 0); },
      /** @param {string} id @returns {string} */
      columnTotalText(id) { return this.num(this.totals.columns[id] ?? 0, 0); },
      get grandTotalText() { return this.num(this.totals.grand, 0); },

      // ─── Table export ─────────────────────────────────────
      /** The plan for the table menu. */
      planTableExport() { return planTable(this.model, this.t); },
      /** The check sheet for the table menu. */
      checkSheetTableExport() {
        const table = linkable(checkSheetTable(this.model, this.t), { table: 'checksheet', params: {} });
        return table && { ...table, linked: checkSheetTable(this.model, this.t, true) };
      },

      // ─── Handlers ─────────────────────────────────────────
      /**
       * Preview of a gesture: the dragged row pale, at the target a mark on the
       * side where it lands.
       * @param {'items'|'categories'} group @param {string} id @param {number} index @returns {string}
       */
      dropClass(group, id, index) {
        const p = this.state.dropPreview;
        if (!p || p.group !== group) return '';
        if (p.id === id) return 'data-collection-plan__row--dragging';
        if (p.index !== index) return '';
        const from = /** @type {Array<{ id: string }>} */ (this.model[group]).findIndex((x) => x.id === p.id);
        return from < index ? 'data-collection-plan__row--drop-after' : 'data-collection-plan__row--drop-before';
      },
      /** @param {string} selector focus after the next rendering */
      focusLater(selector) {
        this.$nextTick(() => { /** @type {HTMLElement|null} */ (this.$root.querySelector(selector))?.focus(); });
      },
      /** Append a plan row and focus its metric. */
      addItemAndFocus() { this.focusLater(`[data-item-metric="${this.model.addItem({})}"]`); },
      /** Append a category and focus its name. */
      addCategoryAndFocus() { this.focusLater(`[data-category-name="${this.model.addCategory({})}"]`); },
      /** Append a column and focus its name. */
      addColumnAndFocus() { this.focusLater(`[data-column-name="${this.model.addColumn({})}"]`); },
      /** @param {HTMLInputElement} el @returns {number} the stored marks of the field */
      storedCount(el) { return this.countAt(el.dataset.categoryId ?? '', el.dataset.columnId ?? ''); },
      /** @param {HTMLInputElement} el @param {number} count */
      writeTyped(el, count) {
        this.model.setCount({ categoryId: el.dataset.categoryId ?? '', columnId: el.dataset.columnId ?? '', count });
      },
      /** Write a valid count, reject anything else at the field. @param {Event} event */
      countInput(event) {
        const el = /** @type {HTMLInputElement} */ (event.target);
        const stored = this.storedCount(el);
        typing ??= { before: stored, written: stored, refused: false };
        const raw = el.value.trim();
        // Digits only: "1," would count as 1, the field would be redrawn
        // without the comma, and the next key would make "15" of "1,5".
        const count = Number(raw);
        const valid = /^\d*$/.test(raw) && count <= MAX_COUNT;
        typing.refused = !valid;
        if (!valid) {
          const text = this.t('countRejected');
          markRejection(el, text);
          ctx.notify(text, 'warning');
          return;
        }
        clearRejection(el);
        this.writeTyped(el, count);
        typing.written = count;
      },
      /**
       * End of an input: a refused one gives back the count from before typing,
       * unless someone else has written meanwhile (undo, agent).
       * @param {Event} event
       */
      countCommit(event) {
        const el = /** @type {HTMLInputElement} */ (event.target);
        if (typing?.refused && typing.before !== typing.written && this.storedCount(el) === typing.written) this.writeTyped(el, typing.before);
        typing = null;
        el.value = String(this.storedCount(el) || '');
      },
      /** Leaving the field also drops the mark of a rejection. @param {Event} event */
      countBlur(event) {
        this.countCommit(event);
        clearRejection(/** @type {HTMLInputElement} */ (event.target));
      },
    };
  })],
});
