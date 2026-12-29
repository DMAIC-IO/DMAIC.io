/**
 * D.Mike — Diagramm-Vorschlag: Viewmodel.
 *
 * Die gewählten Spalten sind Bezüge im Model; Namen, Rollen und Werte kommen
 * live über den Leser `ctx.source`. Auswahl, Rangliste, gezeigte Wahl und Zielmodul
 * sind Ableitungen des Models, die Vorschau ist `computed`; die Vorschau zeichnen Diagramm-Widgets.
 *
 * Die Datensammlung setzt die Spalten über `ctx.instances`; the run
 * `openInModule` adds the chart the same way, and its button then shows it.
 */
import { createModule } from '../../../core/template-module.js';
import { command, list, columnRef, text, setFields } from '../../../core/model.js';
import { requireEnum } from '../../../core/validate.js';
import { getSuggestionsFor } from '../../../core/chart-suggestions/chart-suggestions.js';
import { asyncTask, rejectedText } from '../../../core/async-task.js';
import { fillInstance } from '../../../core/instance-handoff.js';
import { readOnlyReason } from '../../../core/write-guard.js';
import descriptor from '../module.js';
import { State } from '../domain/model.js';
import { liveColumns, checkRefs, shownType } from '../domain/columns.js';
import { columnOptions } from '../../../core/source-columns.js';
import { prefillFor } from '../domain/prefill.js';
import { buildPreview } from '../domain/panels.js';
import { fromExample } from '../io/example.js';
import { thumbIcon, thumbRaw } from './thumbs.js';

/**
 * Die Lesefläche dieses Moduls, wie `read()` sie liefert.
 *
 * @typedef {object} ApiRead
 * @property {Selection|null} selection  the selected columns and their source sheet, or null without a selection
 * @property {import('../domain/model.js').SuggestionEntry[]} suggestions  the matching charts in rank order, with translation keys instead of texts
 * @property {string|null} selectedChartType  the picked chart type, or null without suggestions
 * @property {string|null} openTarget  module id openInModule creates, or null for a preview-only type
 * @property {object[]} pickableColumns  the columns setColumns accepts, each `{ key, name }`
 * @property {import('../domain/panels.js').Preview} preview  the chart data of the shown preview: one chart, a panel set or none
 */

/** @typedef {import('../domain/model.js').Selection} Selection */

/**
 * Ein Diagrammvorschlag als Karte der Galerie, mit übersetzten Texten.
 *
 * @typedef {object} Suggestion
 * @property {string} type  chart type, the value pickChart accepts
 * @property {string} title  translated title
 * @property {string} notes  translated note, or '' without one
 */

/** @typedef {import('../domain/panels.js').Preview} Preview */
/** @typedef {import('../domain/panels.js').Cell} Cell */

const NO_PREVIEW = Object.freeze({ kind: 'none' });

export default createModule({
  descriptor,
  Model: State,
  history: true,
  fromExample,
  commands: {
    setColumns: command({
      params: { refs: list(columnRef({ nullable: false })) },
      returns: list(text()),
      run({ refs }) {
        checkRefs(refs, this.pickableKeys());
        setFields(this.model, { columns: refs });
        return this.snapshot(refs).ranking.map((s) => s.type);
      },
    }),
    pickChart: command({
      params: { type: text() },
      run({ type }) {
        const { ranking } = this.snapshot(this.model.columns);
        requireEnum('type', type, ranking.map((s) => s.type));
        if (type === this.model.pick) return;
        setFields(this.model, { pick: type });
      },
    }),
  },
  asyncTasks: {
    openInModule: asyncTask({
      /** @returns {string|null} why nothing can be created */
      blocked() { return readOnlyReason(this.model); },
      /** @returns {Promise<{ instanceId: string, moduleId: string }|null>} the new chart, or null for a preview-only type */
      async run() {
        const { cols, shown } = this.snapshot(this.model.columns);
        const prefill = prefillFor(this.model.columns, shown, cols);
        if (!prefill) return null;
        const texts = { failed: this.t('openFailed'), notSaved: this.t('openNotSaved') };
        return fillInstance(this._ui.services, { moduleId: prefill.target, values: prefill.values }, texts);
      },
    }),
  },
  /** @type {import('../../../core/template-module.js').ViewFn<import('../domain/model.types.js').StateModel, {}>} */
  view(ctx) {
    return {
      computed: {
        /**
         * Die Spalten, die setColumns annimmt.
         * @returns {{ key: string, name: string }[]}
         */
        pickableColumns() {
          return columnOptions(ctx.source);
        },
        /**
         * Die Vorschau des gezeigten Diagramms.
         * @returns {Preview}
         */
        preview() {
          const type = this.selectedChartType;
          if (typeof type !== 'string') return NO_PREVIEW;
          return buildPreview(type, this.liveColumns, this.labels, ctx.i18n.getLanguage());
        },
      },

      // ─── Arbeitsblatt (live, nicht in read()) ─────────────
      /** Die gewählten Spalten mit Werten. */
      get liveColumns() { return liveColumns(this.model.columns, ctx.source); },
      /**
       * Spalten, Rangliste und gezeigte Wahl für diese Bezüge, frisch gerechnet —
       * für Kommandos, die nicht auf die nächste Runde der `computed` warten.
       * @param {Array<{ instanceId: string, sheetId?: string, columnId: string }>} refs
       * @returns {{ cols: import('../domain/columns.js').LiveColumn[], ranking: Array<{ type: string, i18nKey: string, notesKey: string|null }>, shown: string|null }}
       */
      snapshot(refs) {
        const cols = liveColumns(refs, this._ui?.source ?? ctx.source);
        const ranking = getSuggestionsFor(cols);
        return { cols, ranking, shown: shownType(ranking, this.model.pick) };
      },
      /** Schlüssel der wählbaren Spalten. @returns {string[]} */
      pickableKeys() { return columnOptions(this._ui?.source ?? ctx.source).map((c) => c.key); },
      /** Texte der Vorschau; `previewUnavailable` behält `{type}` (die Domäne setzt ihn ein). */
      get labels() {
        return {
          frequency: this.t('axis.frequency'), observation: this.t('axis.observation'), count: this.t('axis.count'),
          proportion: this.t('axis.proportion'), mean: this.t('axis.mean'), other: this.t('axis.other'),
          otherCategories: this.t('axis.otherCategories'), percentile: this.t('axis.percentile'),
          variable: this.t('axis.variable'), value: this.t('axis.value'), cumulativeSum: this.t('axis.cumulativeSum'),
          previewUnavailable: this.t('axis.previewUnavailable'),
        };
      },

      // ─── Galerie ──────────────────────────────────────────
      /**
       * Die Vorschläge mit übersetztem Titel und Hinweis, in Rangfolge.
       * @returns {Suggestion[]}
       */
      get suggestionCards() {
        if (!Array.isArray(this.suggestions)) return [];
        return this.suggestions.map((/** @type {{ chartType: string, titleKey: string, noteKey: string|null, vars: Record<string, string|number> }} */ s) => ({
          type: s.chartType,
          title: this.t(s.titleKey, s.vars),
          notes: s.noteKey ? this.t(s.noteKey, s.vars) : '',
        }));
      },
      get hasSuggestions() { return this.suggestionCards.length > 0; },
      get emptyText() { return this.t(this.selection ? 'emptyStateNoMatch' : 'emptyStateNoSelection'); },
      get selectionColumns() { return this.selection && Array.isArray(this.selection.columns) ? this.selection.columns : []; },
      get selectionLabel() { return this.t('selectionLabel', { n: this.selectionColumns.length }); },
      /** @param {string} role @returns {string} */
      roleName(role) { return this.t(`role.${role}`); },
      /** @param {{ type: string }} s @returns {boolean} */
      isActive(s) { return s.type === this.selectedChartType; },
      /** @param {string} type @returns {string} */
      thumbIcon(type) { return thumbIcon(type); },
      /** @param {string} type @returns {boolean} */
      thumbRaw(type) { return thumbRaw(type); },

      // ─── Im eigenen Modul öffnen ──────────────────────────
      /** Why the chart cannot be opened, else `null`. @returns {string|null} */
      get openBlocked() { return this._asyncTaskHost.blockedReason('openInModule'); },
      get isOpenLocked() { return this.openBlocked !== null || this._asyncTasks.openInModule.running; },
      /** Create the chart and show it, once it is complete. @returns {Promise<void>} */
      async openChart() {
        const out = await this._asyncTaskHost.start('openInModule', {});
        if (out.status === 'rejected') ctx.notify(rejectedText(ctx.i18n, out), 'error');
        if (out.status === 'done' && out.value) ctx.eventBus.emit('module:activated', { instanceId: out.value.instanceId });
      },

      // ─── Vorschau ─────────────────────────────────────────
      /** Der gezeigte Vorschlag, oder null. */
      get shownSuggestion() {
        return this.suggestionCards.find((s) => s.type === this.selectedChartType) ?? null;
      },
      get previewTitle() { return this.shownSuggestion?.title ?? ''; },
      get previewNotes() { return this.shownSuggestion?.notes ?? ''; },
      /** Hinweis statt Diagramm: keine Vorschau für den Typ, oder ein Fehler beim Rechnen. */
      get previewPlaceholder() {
        const p = this.preview;
        if (p && typeof p === 'object' && 'error' in p) return String(p.error);
        if (p?.kind !== 'none' || typeof this.selectedChartType !== 'string') return '';
        return this.t('axis.previewUnavailable', { type: this.selectedChartType });
      },
      /** @returns {any} Konfiguration des einen Diagramms, sonst null */
      get previewConfig() { return this.preview?.kind === 'single' ? this.preview.config : null; },
      /** @param {string} name @returns {boolean} */
      isWidget(name) { return this.preview?.kind === 'single' && this.preview.widget === name; },
      get isPanels() { return this.preview?.kind === 'panels'; },
      /** @returns {Cell[]} */
      get previewCells() { return this.isPanels ? this.preview.cells : []; },
      get previewLayoutClass() { return this.isPanels ? `chart-suggestion__matrix--${this.preview.layout}` : ''; },
      get previewGridStyle() { return this.isPanels ? { '--matrix-n': String(this.preview.n) } : {}; },
      get previewNoteText() {
        const note = this.isPanels ? this.preview.note : null;
        return note ? this.t('notes.matrixTruncated', { shown: note.shown, total: note.total }) : '';
      },
      /** @param {Cell} cell @param {string} name @returns {boolean} */
      cellIs(cell, name) { return cell.widget === name; },
      /** @param {Cell} cell @returns {boolean} */
      cellHasText(cell) { return cell.widget === null && !cell.placeholder && cell.label !== ''; },
      /** @param {Cell} cell @returns {string} */
      cellClass(cell) {
        if (cell.widget !== null || cell.placeholder) return '';
        return cell.label !== '' ? 'chart-suggestion__matrix-cell--diag' : 'chart-suggestion__matrix-cell--empty';
      },
    };
  },
});
