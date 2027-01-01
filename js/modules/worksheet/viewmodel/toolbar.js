/**
 * D.Mike — Arbeitsblatt: Werkzeugleiste, Raster und Statuszeile (viewmodel/toolbar.js)
 *
 * Teil des view-Blocks: Konfiguration des Widgets `datagrid` für das aktive
 * Blatt (nur lesend im abgeschlossenen Projekt), Rückgängig/Wiederholen über
 * den Verlauf des Kerns (`ctx.history`),
 * Auswahl leeren, Exportmenü, Datei-Eingabe (Auswahl und Ablegen), die
 * Statuszeile und der Diagrammvorschlag (öffnet `chart-suggestion` in der
 * eigenen Phase, wie die Altform). Die Auswahl des Rasters steht als
 * Ansichtszustand in `model.gridView[<Blatt-id>]`.
 */
import { userError } from '../../../core/user-error.js';
import { validRolesForType } from '../../../core/datagrid/datagrid-roles.js';
import { IMPORT_ACCEPT, canImport, extensionOf, prepareWorksheetImport } from '../io/import.js';
import { commandErrorText } from '../../../core/command-directives.js';
import { rejectedText } from '../../../core/async-task.js';
import { hasLinkedColumns, planPaste, requireFreeRows, sheetOf } from '../domain/commands-cells.js';
import { lossLists, lossTotals } from '../../../core/parser/type-loss.js';
import { skippedTexts, withSkipped } from '../../../core/parser/skipped.js';
import { activeSheetOf } from './sheets.js';
import { createImportBudget } from '../../../core/import-limits.js';
import { importLimitProfile } from '../../../core/import-limit-profiles.js';
import { ImportError, importErrorText } from '../../../core/import-file.js';

/** Rollen des Rasters → Kommandos (Model; `pasteClipboard`, `gridView`, `openFormulaEditor`, `exportAs`: Viewmodel). */
const GRID_COMMANDS = Object.freeze({
  setCells: 'setCells', setFormula: 'setFormula', pasteBlock: 'pasteClipboard', fillRange: 'fillRange',
  moveCells: 'moveCells', clearRange: 'clearRange', addColumn: 'addColumn', removeColumn: 'removeColumn',
  moveColumn: 'moveColumn',
  renameColumn: 'renameColumn', addRows: 'addRows', removeRows: 'removeRows', moveRow: 'moveRow',
  sortRows: 'sortRows', setColumnType: 'setColumnType', setColumnFormat: 'setColumnFormat',
  setColumnRole: 'setColumnRole', gridView: 'gridView', openFormulaEditor: 'openFormulaEditor',
  exportAs: 'exportAs', removeTableLink: 'removeTableLink',
});

/** The same without the row roles: rows of a linked sheet stay where they are. */
const LINKED_GRID_COMMANDS = Object.freeze(Object.fromEntries(
  Object.entries(GRID_COMMANDS).filter(([role]) => !['addRows', 'removeRows', 'moveRow', 'sortRows'].includes(role)),
));

/** Alle Merkmale des Rasters an, Formelzellen öffnen den Formel-Editor des Moduls. */
const GRID_FEATURES = Object.freeze({
  formulas: true, roles: true, structure: true, sort: true, fill: true, clipboard: true,
  stats: true, scan: true, formulaEditor: true,
});

/** Types that can drop or change a text, with the keys of their names. */
const LOSS_TYPE_KEYS = Object.freeze({
  numeric: 'typeNumeric', currency: 'typeCurrency', percent: 'typePercent', date: 'typeDate', time: 'typeTime',
});

/** @param {any[]|undefined} values @returns {boolean} hat die Spalte einen Wert? */
function hasData(values) {
  if (!Array.isArray(values)) return false;
  for (const v of values) if (v != null && v !== '') return true;
  return false;
}

/**
 * Die gewählten Spalten (Bereich und Strg+Klick), aufsteigend.
 * @param {any} selection @param {number} count Spaltenzahl
 * @returns {number[]}
 */
export function selectedColumns(selection, count) {
  const set = new Set();
  if (selection) {
    const a = Math.min(selection.startCol, selection.endCol);
    const b = Math.max(selection.startCol, selection.endCol);
    for (let i = a; i <= b; i++) if (i >= 0 && i < count) set.add(i);
    for (const i of selection.extraCols ?? []) if (i >= 0 && i < count) set.add(i);
  }
  return [...set].sort((x, y) => x - y);
}

/**
 * Die Spalten für den Diagrammvorschlag: die Auswahl, sonst die einzige Spalte
 * mit Werten (wenn genau eine Werte hat).
 * @param {any} sheet @param {any} selection
 * @returns {number[]}
 */
export function suggestColumns(sheet, selection) {
  const picked = selectedColumns(selection, sheet.columns.length);
  if (picked.length > 0) return picked;
  const withData = [];
  sheet.data.columns.forEach((/** @type {any[]} */ col, /** @type {number} */ i) => { if (hasData(col)) withData.push(i); });
  return withData.length === 1 ? withData : [];
}

/**
 * Werkzeugleisten-Teil des view-Blocks.
 * @param {any} ctx
 * @returns {Record<string, any>}
 */
export function toolbarView(ctx) {
  /** @type {(() => void)|null} */
  let onDocClick = null;
  /** Die offene Rollenbestätigung (Dialogdienst), zum Abbrechen beim Abbau. @type {{ cancel: () => void }|null} */
  let roleApi = null;
  /** The open question of an import or a paste, to cancel it on teardown. @type {{ cancel: () => void }|null} */
  let questionApi = null;
  /**
   * From the request for that question until its answer, also before the dialog
   * stands: its rows and its answer belong to one import or paste.
   */
  let asked = false;
  /** @type {AbortController|null} */
  let importController = null;
  /** @type {(() => void)|null} */
  let onStatus = null;
  return {
    init() {
      onDocClick = () => { if (this.state.exportOpen) this.state.exportOpen = false; };
      document.addEventListener('click', onDocClick);
      const sm = ctx.context.stateManager;
      this.state.projectCompleted = sm.isCompleted?.() === true;
      onStatus = () => { this.state.projectCompleted = sm.isCompleted?.() === true; };
      ctx.context.eventBus?.on?.('project:status-changed', onStatus);
    },
    destroy() {
      if (onDocClick) document.removeEventListener('click', onDocClick);
      onDocClick = null;
      if (onStatus) ctx.context.eventBus?.off?.('project:status-changed', onStatus);
      onStatus = null;
      roleApi?.cancel();
      roleApi = null;
      this.cancelImport();
      questionApi?.cancel();
      questionApi = null;
    },

    /** Gespeicherte Ansicht des aktiven Blatts (Spaltenbreiten, Auswahl) oder `null`. */
    get activeView() { return this.model.gridView[activeSheetOf(this).id] ?? null; },

    /**
     * Das Raster meldet seine Auswahl entprellt (300 ms): eine Aktion,
     * die sie liest (Löschen, Formel-Editor, Diagrammvorschlag), lässt sie
     * vorher sofort melden — sonst träfe sie die zuletzt gemeldete, alte Auswahl.
     */
    flushGridView() {
      /** @type {any} */ (this.$root?.querySelector('.worksheet__grid-host'))?._datagrid?.flushView?.();
    },

    /**
     * Vor einem API-Stapel (api-host `settle`): eine offene
     * Zellbearbeitung als eigenen Schritt übernehmen, wie Enter, und die
     * Ansicht melden — sonst verwürfe der Stapel die Eingabe (Zeilen
     * verschoben) oder sie überschriebe danach seinen Wert.
     */
    flushPendingWork() {
      const grid = /** @type {any} */ (this.$root?.querySelector('.worksheet__grid-host'))?._datagrid;
      grid?.commitEdit?.();
      grid?.flushView?.();
    },

    /** Konfiguration des Rasters für das aktive Blatt. */
    get gridConfig() {
      const sheet = activeSheetOf(this);
      const view = this.model.gridView[sheet.id];
      return {
        // Abgeschlossenes Projekt: nur lesen (die Altform fragte das Raster, `_isReadOnly`);
        // reaktiv über `project:status-changed`, ohne Neuladen.
        readOnly: this.state.projectCompleted,
        features: GRID_FEATURES,
        commands: hasLinkedColumns(sheet) ? LINKED_GRID_COMMANDS : GRID_COMMANDS,
        commandArgs: { sheetId: sheet.id },
        view: { colWidths: view?.colWidths ?? {}, selection: view?.selection ?? null },
      };
    },

    /** Does the active sheet hold a linked table? Locks the row button. */
    get rowsFixed() { return hasLinkedColumns(activeSheetOf(this)); },

    // ─── Verlauf (Kern) ──────────────────────────────────────
    /** Kann zurückgenommen werden? Sperrt den Knopf. */
    get canUndo() { return ctx.history?.can('undo') ?? false; },
    /** Kann wiederholt werden? Sperrt den Knopf. */
    get canRedo() { return ctx.history?.can('redo') ?? false; },
    /**
     * Knöpfe Rückgängig/Wiederholen der eigenen Leiste: ein Schritt
     * im Verlauf des Kerns (wie Strg+Z/Strg+Y).
     * @param {'undo'|'redo'} dir
     * @returns {boolean} `false` bei leerem Verlauf oder abgeschlossenem Projekt
     */
    stepHistory(dir) { return ctx.history?.step(dir) ?? false; },

    // ─── Auswahl, Export, Datei ──────────────────────────────
    /** Die Auswahl des Rasters leeren (Kommando `clearRange`); ohne Auswahl nichts. */
    deleteSelection() {
      this.flushGridView();
      const sel = this.activeView?.selection;
      if (!sel) return;
      const sheetId = activeSheetOf(this).id;
      try {
        this.model.clearRange({
          sheetId,
          c0: Math.min(sel.startCol, sel.endCol), r0: Math.min(sel.startRow, sel.endRow),
          c1: Math.max(sel.startCol, sel.endCol), r1: Math.max(sel.startRow, sel.endRow),
        });
      } catch (err) {
        console.warn('[worksheet] clearRange failed', err);
        ctx.notify(commandErrorText(this._ui, err, this.t('deleteSelectionFailed')), 'error');
      }
    },

    /** Exportmenü auf/zu. @param {Event} event */
    toggleExport(event) {
      event?.stopPropagation();
      this.state.exportOpen = !this.state.exportOpen;
    },

    /** Klasse des Exportmenüs. */
    get exportMenuClass() { return this.state.exportOpen ? 'open' : ''; },

    /** `aria-expanded` des Exportknopfs. */
    get exportExpanded() { return this.state.exportOpen ? 'true' : 'false'; },

    /** Formats of the file choice and of dropping a file. */
    get importAccept() { return IMPORT_ACCEPT; },

    get importStatusText() {
      if (this.state.importStage === 'preparing') return this.t('importPreparing');
      if (this.state.importStage === 'committing') return this.t('importCommitting');
      return this.state.importCancelled ? this.t('importCancelled') : '';
    },

    cancelImport() {
      if (this.state.importStage !== 'preparing') return;
      importController?.abort();
    },

    /**
     * A chosen or dropped file replaces the content of the active sheet (command
     * `importColumns`). It asks which sheet to take when the file has several,
     * and before the sheet leaves out or changes something the file holds.
     * @param {File} file
     * @param {{ budget?: import('../../../core/import-limits.js').ImportBudget, signal?: AbortSignal,
     *   onProgress?: (p: import('../../../core/parser/import-worker-client.js').ImportProgress) => void,
     *   onCommitting?: () => void, parse?: typeof import('../../../core/parser/index.js').parseImportFile }} [options]
     * @returns {Promise<void>}
     */
    async importFile(file, { budget, signal: ownerSignal, onProgress, onCommitting, parse } = {}) {
      if (importController) return;
      const ext = extensionOf(file.name);
      if (!canImport(file.name)) {
        ctx.notify(this.t('importUnsupported', { ext }), 'error');
        return;
      }
      const sheetId = activeSheetOf(this).id;
      importController = new AbortController();
      const signal = ownerSignal ? AbortSignal.any([ownerSignal, importController.signal]) : importController.signal;
      this.state.importStage = 'preparing';
      this.state.importProgress = null;
      this.state.importCancelled = false;
      const startCommit = () => {
        this.state.importStage = 'committing';
        onCommitting?.();
      };
      try {
        const pending = await ctx.context.prepareInstanceImport?.();
        requireFreeRows(sheetOf(pending?.value ?? this.model, sheetId));
        const { profile } = budget ?? createImportBudget(importLimitProfile(`worksheet.${ext}`));
        // Totals of a budget add up, so every read gets a budget of its own.
        const read = (textColumns = []) => prepareWorksheetImport(file, {
          budget: createImportBudget(profile, { signal }),
          signal,
          onProgress: (progress) => {
            if (progress.totalBytes > 0) this.state.importProgress = Math.round(100 * progress.readBytes / progress.totalBytes);
            onProgress?.(progress);
          },
        }, { textColumns, parse });
        const sheet = await this.pickImport(read, signal);
        if (!sheet) return;
        const run = model => model.importColumns({ sheetId, columns: sheet.columns });
        if (pending) {
          await pending.commit(run, { sourceBytes: file.size, signal, onCommitting: startCommit });
        } else {
          startCommit();
          run(this.model);
        }
        const done = { name: file.name, cols: sheet.columns.length, rows: sheet.rowCount };
        const withLoss = sheet.losses.length > 0;
        const message = withLoss ? this.t('importDoneWithLoss', { ...done, ...lossTotals(sheet.losses) }) : this.t('importDone', done);
        ctx.notify(withSkipped(message, sheet.skipped, this.t), withLoss || sheet.skipped ? 'warning' : 'success');
      } catch (err) {
        if (this.state.importStage === 'preparing' && (signal.aborted || (err instanceof ImportError && err.code === 'cancelled'))) {
          this.state.importCancelled = true;
        } else {
          console.warn('[worksheet] import', err);
          ctx.notify(err instanceof ImportError ? importErrorText(err, ctx.i18n) : commandErrorText(this._ui, err, this.t('importFailed')), 'error');
        }
      } finally {
        const focused = document.activeElement;
        const restoreFocus = focused?.hasAttribute('data-import-cancel') && this.$root?.contains(focused);
        importController = null;
        this.state.importStage = 'idle';
        if (restoreFocus) this.$nextTick(() => this.$root?.querySelector('[data-action="import"]')?.focus());
      }
    },

    /**
     * The sheet of a file to import, after the questions it raises.
     * @param {(textColumns?: import('../../../core/parser/column-types.js').TextColumn[]) => Promise<import('../io/import.js').ImportSheet[]>} read
     * @param {AbortSignal} signal
     * @returns {Promise<import('../io/import.js').ImportSheet|null>} `null`: cancelled, or said why not
     */
    async pickImport(read, signal) {
      const cancelled = () => {
        this.state.importCancelled = true;
        return null;
      };
      const refused = () => {
        if (asked) ctx.notify(this.t('questionOpen'), 'error');
        return asked;
      };
      const sheets = await read();
      if (sheets.length === 0) {
        ctx.notify(this.t('importEmpty'), 'error');
        return null;
      }
      let sheet = sheets[0];
      if (sheets.length > 1) {
        if (refused()) return null;
        const picked = await this.askSheet(sheets, signal);
        if (!picked || signal.aborted) return cancelled();
        sheet = picked;
      }
      if (sheet.columns.length === 0) {
        ctx.notify(withSkipped(this.t('importEmpty'), sheet.skipped, this.t), 'error');
        return null;
      }
      if (sheet.losses.length > 0 || sheet.skipped) {
        if (refused()) return null;
        const asText = await this.askLosses(sheet.losses, this.t('lossImport'), signal, sheet.skipped);
        if (!asText || signal.aborted) return cancelled();
        if (asText.length > 0) {
          const { index, losses } = sheet;
          const textColumns = losses.filter((l) => asText.includes(l.column)).map(({ column, name }) => ({ sheet: index, column, name }));
          sheet = (await read(textColumns)).find((s) => s.index === index) ?? sheet;
        }
      }
      return signal.aborted ? cancelled() : sheet;
    },

    /**
     * Asks which sheet of a file to import. The caller checks `asked` first.
     * @param {import('../io/import.js').ImportSheet[]} sheets @param {AbortSignal} [signal] closes the question
     * @returns {Promise<import('../io/import.js').ImportSheet|null>} `null`: cancelled
     */
    async askSheet(sheets, signal) {
      this.state.sheetDraft = sheets.map((s, i) => ({
        value: String(i), label: this.t('importSheetOption', { name: s.name, cols: s.columns.length, rows: s.rowCount }),
      }));
      this.state.sheetPicked = '0';
      const ok = await this.ask({
        title: this.t('importSheetTitle'), content: this.$refs.sheetForm, confirmLabel: this.t('lossImport'), focus: 'select', signal,
      });
      const picked = sheets[Number(this.state.sheetPicked)] ?? null;
      this.state.sheetDraft = [];
      return ok ? picked : null;
    },

    /** @param {Event} event */
    onSheetPicked(event) {
      this.state.sheetPicked = /** @type {HTMLSelectElement} */ (event.target).value;
    },

    /**
     * Opens a question of an import or a paste; `asked` holds until it is answered.
     * @param {{ title: string, content: HTMLElement, confirmLabel: string, focus: string, signal?: AbortSignal }} question
     *   `focus`: selector of the first field; `signal` closes the question
     * @returns {Promise<boolean>} confirmed
     */
    async ask({ title, content, confirmLabel, focus, signal }) {
      asked = true;
      const close = () => questionApi?.cancel();
      signal?.addEventListener('abort', close, { once: true });
      try {
        await this.$nextTick();
        if (signal?.aborted) return false;
        return await ctx.dialog.form({
          title,
          content,
          confirmLabel,
          cancelLabel: ctx.i18n.t('common.cancel'),
          onMount: (/** @type {HTMLElement} */ body, /** @type {any} */ dialogApi) => {
            questionApi = dialogApi ?? null;
            if (signal?.aborted) close();
            this.$nextTick(() => /** @type {HTMLElement|null} */ (body.querySelector(focus))?.focus());
          },
        }) === true;
      } finally {
        signal?.removeEventListener('abort', close);
        questionApi = null;
        asked = false;
      }
    },

    /**
     * Body of the viewmodel command `pasteClipboard`: writes at once when no
     * text is dropped or changed, else asks first.
     * @param {{ sheetId: string, columnId: string, startRow: number, rows: string[][], header?: boolean }} args
     * @throws {Error} it has to ask while another question is open
     */
    startPaste({ sheetId, ...block }) {
      const { losses } = planPaste(sheetOf(this.model, sheetId), block);
      if (losses.length === 0) {
        this.model.pasteBlock({ sheetId, ...block });
        return;
      }
      if (asked) {
        throw userError(this.t('questionOpen'), {
          message: 'pasteClipboard has to ask about dropped texts, but another question is still open; answer it first or use pasteBlock, which does not ask',
        });
      }
      const ask = vm => vm.askThenPaste({ sheetId, ...block }, losses);
      if (this._ui.continueInView) {
        void this._ui.continueInView(ask);
      } else {
        const paste = ask(this);
        this._ui.waitForAgentWork?.(paste);
      }
    },

    /**
     * @param {any} args of `pasteBlock` @param {import('../domain/commands-cells.js').ColumnLoss[]} losses
     * @returns {Promise<void>}
     */
    async askThenPaste(args, losses) {
      const textColumns = await this.askLosses(losses, this.t('lossPaste'));
      if (!textColumns) return;
      let out;
      try {
        out = this.model.pasteBlock({ ...args, textColumns });
      } catch (err) {
        console.warn('[worksheet] pasteBlock', err);
        ctx.notify(commandErrorText(this._ui, err, this.t('pasteFailed')), 'error');
        return;
      }
      if (out.losses) ctx.notify(this.t('pasteDoneWithLoss', lossTotals(out.losses)), 'warning');
    },

    /**
     * Names the texts that find no place in the type of their column and lets
     * the user take a column as text; names what a file holds and the sheet does
     * not. Asks nothing when there is none. The caller checks `asked` first: one question at a time.
     * @param {import('../domain/commands-cells.js').ColumnLoss[]} losses
     * @param {string} confirmLabel
     * @param {AbortSignal} [signal]
     * @param {import('../../../core/parser/skipped.js').Skipped} [skipped]
     * @returns {Promise<number[]|null>} positions of the columns taken as text; `null`: cancelled
     */
    async askLosses(losses, confirmLabel, signal, skipped) {
      if (losses.length === 0 && !skipped) return [];
      const lang = this._ui.i18n.getLanguage();
      this.state.lossDraft = losses.map((l) => {
        const lists = lossLists(l, this.t, lang);
        return {
          column: l.column,
          name: l.name,
          typeLabel: this.t(LOSS_TYPE_KEYS[l.type]),
          lost: l.lost ? this.t('lossLost', { n: l.lost.count, list: lists.lost }) : '',
          changed: l.changed ? this.t('lossChanged', { n: l.changed.count, list: lists.changed }) : '',
          asText: false,
        };
      });
      this.state.skippedDraft = skippedTexts(skipped, this.t);
      const title = this.t(losses.length > 0 ? 'lossTitle' : 'skippedTitle');
      const ok = await this.ask({ title, content: this.$refs.lossForm, confirmLabel, focus: 'input', signal });
      const picked = this.state.lossDraft.filter((r) => r.asText).map((r) => r.column);
      this.state.lossDraft = [];
      this.state.skippedDraft = [];
      return ok ? picked : null;
    },

    /** @param {{ name: string }} row @returns {string} name of the checkbox for screen readers */
    lossAsTextLabel(row) { return this.t('lossAsTextOf', { name: row.name }); },

    /** @param {Event} event @param {{ asText: boolean }} row */
    onLossAsText(event, row) {
      row.asText = /** @type {HTMLInputElement} */ (event.target).checked;
    },

    // ─── Statuszeile ─────────────────────────────────────────
    /** „5 Spalten × 100 Zeilen“ des aktiven Blatts. */
    get statusDims() {
      void this.model.$tableRev;
      const sheet = activeSheetOf(this);
      return this.t('statusDims', { cols: sheet.columns.length, rows: sheet.data.rowCount });
    },

    /**
     * Ereignis `datagrid-selection` des Rasters: die gezeigte Auswahl
     * für die Statuszeile (R19 c), ohne auf `gridView` zu warten.
     * @param {CustomEvent} event
     */
    onGridSelection(event) {
      const s = event?.detail?.selection ?? null;
      this.state.liveSelectionSheetId = activeSheetOf(this).id;
      this.state.liveSelection = s ? {
        startCol: s.startCol, startRow: s.startRow, endCol: s.endCol, endRow: s.endRow,
        activeCol: s.activeCol, activeRow: s.activeRow,
      } : null;
    },

    /** Auswahl: „3×2 ausgewählt“ oder die aktive Zelle „C1[4]“. */
    get statusSelection() {
      const live = this.state.liveSelectionSheetId === activeSheetOf(this).id;
      const sel = live ? this.state.liveSelection : this.activeView?.selection;
      if (!sel) return '';
      const rows = Math.abs(sel.endRow - sel.startRow) + 1;
      const cols = Math.abs(sel.endCol - sel.startCol) + 1;
      if (rows * cols > 1) return this.t('statusSelection', { rows, cols });
      return `${activeSheetOf(this).columns[sel.activeCol]?.shortName || '?'}[${sel.activeRow + 1}]`;
    },

    // ─── Diagrammvorschlag ───────────────────────────────────
    /** Lässt sich ein Diagramm vorschlagen (Spalten gewählt, alle mit Werten)? */
    get canSuggest() {
      void this.model.$tableRev;
      const sheet = activeSheetOf(this);
      const idx = suggestColumns(sheet, this.activeView?.selection);
      return idx.length > 0 && idx.every((i) => hasData(sheet.data.columns[i]));
    },

    /** Kurzinfo des Vorschlagknopfs. */
    get suggestTitle() { return this.canSuggest ? this.t('suggestChartTitle') : this.t('suggestChartNoSelection'); },

    /**
     * Rumpf des Viewmodel-Kommandos `suggestChart`: erst die Rollen der
     * Spalten bestätigen lassen, die noch nicht bestätigt sind, dann
     * `chart-suggestion` öffnen.
     * @throws {Error} ohne passende Spalten (übersetzte Meldung)
     */
    startChartSuggestion() {
      this.flushGridView();
      if (!this.canSuggest) throw userError(this.t('suggestChartNoSelection'));
      const sheet = activeSheetOf(this);
      const idx = suggestColumns(sheet, this.activeView?.selection);
      const unconfirmed = idx.filter((i) => sheet.columns[i].roleManual !== true);
      const columnIds = idx.map((i) => sheet.columns[i].id);
      const show = vm => vm.openChartSuggestion(sheet.id, columnIds);
      const ask = vm => vm.confirmRolesThen(sheet, unconfirmed, () => show(vm));
      if (unconfirmed.length && this._ui.continueInView) {
        void this._ui.continueInView(ask);
      } else {
        const pending = unconfirmed.length ? ask(this) : show(this);
        this._ui.waitForAgentWork?.(pending);
      }
    },

    /**
     * Die Rollenbestätigung zeigen; bestätigt: Rollen setzen (ein Schritt),
     * dann `next`.
     * @param {any} sheet @param {number[]} indices @param {() => void|Promise<void>} next
     * @returns {Promise<void>}
     */
    async confirmRolesThen(sheet, indices, next) {
      const label = (/** @type {string} */ role) => ctx.i18n.t(`ui.datagrid.role${role.charAt(0).toUpperCase()}${role.slice(1)}`);
      this.state.roleDraft = indices.map((i) => {
        const col = sheet.columns[i];
        const valid = validRolesForType(col.type);
        return {
          columnId: col.id,
          name: col.name || col.shortName || '?',
          type: col.type || '',
          // Eine Rolle, die der Typ nicht mehr erlaubt, steht als erste Option da.
          role: valid.includes(col.role) ? col.role : (valid[0] ?? col.role),
          options: valid.map((value) => ({ value, label: label(value) })),
        };
      });
      await this.$nextTick();
      // Die Bestätigung ist Inhalt des Moduls (`$refs`, ausgeliehen an
      // dialog.form), kein eigener createDialog: `roleApi` ist die API, die
      // dialog.form selbst über onMount reicht — `destroy` bricht damit ab.
      // Zurückgesetzt wird in `finally`, wie `_api` in createDialog.
      let ok;
      try {
        ok = await ctx.dialog.form({
          title: this.t('confirmRolesTitle'),
          content: this.$refs.roleConfirmForm,
          confirmLabel: this.t('confirmRolesConfirm'),
          cancelLabel: ctx.i18n.t('common.cancel'),
          onMount: (/** @type {HTMLElement} */ body, /** @type {any} */ dialogApi) => {
            roleApi = dialogApi ?? null;
            this.$nextTick(() => /** @type {HTMLElement|null} */ (body.closest('.dialog__window')?.querySelector('.dialog__confirm'))?.focus());
          },
          onConfirm: () => {
            this.confirmRoles({ sheetId: sheet.id, roles: this.state.roleDraft.map((r) => ({ columnId: r.columnId, role: r.role })) });
          },
        });
      } finally {
        roleApi = null;
      }
      this.state.roleDraft = [];
      if (ok === true) await next();
    },

    /**
     * Auswahl einer Rolle in der Bestätigung.
     * @param {Event} event @param {{ role: string }} row
     */
    onRoleDraftChange(event, row) {
      row.role = /** @type {HTMLSelectElement} */ (event.target).value;
    },

    /**
     * Hand the columns to `chart-suggestion` and show it, once they are there.
     * A failure leaves the view here; the core reports it.
     * @param {string} sheetId @param {string[]} columnIds
     * @returns {Promise<void>}
     */
    async openChartSuggestion(sheetId, columnIds) {
      const out = await this._asyncTaskHost.start('toChartSuggestion', { sheetId, columnIds });
      if (out.status === 'rejected') ctx.notify(rejectedText(ctx.i18n, out), 'error');
      if (out.status === 'done') this._ui.services.eventBus.emit('module:activated', out.value);
    },
  };
}
