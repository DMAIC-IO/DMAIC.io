/**
 * D.Mike — Datenimport: Viewmodel.
 *
 * Die akzeptierte File-Quelle bleibt in `ctx.session`. Das Parse-Ergebnis
 * und der laufende Import gehören zur Ansicht. Der auto-Lauf `parse` liest
 * Quelle, Zähler `sourceRev` und die Optionen des aktiven Formats, wartet
 * abbrechbar und parst; sein Wert ist die Zusammenfassung ohne Werte. Die
 * Läufe `importText` (Text wie eine Datei einlesen) und `sendToWorksheet`
 * (gezeigtes Blatt als Schreibplan in ein neues Arbeitsblatt) warten auf ihr
 * Ende; `selectSheet` wählt das Blatt.
 *
 * Dateiauswahl und Ablegen laufen über `x-file-drop` an der Wurzel der
 * Vorlage (`handleFile`).
 */
import { userError } from '../../../core/user-error.js';
import { createModule } from '../../../core/template-module.js';
import { asyncTask } from '../../../core/async-task.js';
import { command, number, boolean, text, oneOf, setFields } from '../../../core/model.js';
import { requireIndex } from '../../../core/validate.js';
import { sameState } from '../../../core/plain-state.js';
import { isReadOnlyError } from '../../../core/write-guard.js';
import { ACCEPT, formatForFilename, parseImportFile } from '../../../core/parser/index.js';
import { ImportError, importErrorText } from '../../../core/import-file.js';
import { importLimitProfile } from '../../../core/import-limit-profiles.js';
import { assertImportQuota, createImportBudget, importStorageBytes, measureImportData } from '../../../core/import-limits.js';
import { lossTotals, nonZero } from '../../../core/parser/type-loss.js';
import { skippedTexts, skippedTotals, withSkipped } from '../../../core/parser/skipped.js';
import { worksheetWrite, commitWorksheetWrite } from '../../../core/worksheet-write.js';
import descriptor from '../module.js';
import { State } from '../domain/model.js';
import { UiState } from './state.js';
import {
  RERUN_DELAY, OPTION_LABEL_KEYS, pause, fmtBytes, parseFailure, summarize, clampSheet,
  previewColumns, previewRows, moreRows, lossRows,
} from './present.js';

/** Frist, in der `importText` und `sendToWorksheet` auf das Ende des Parsens warten. */
const SETTLE_MS = 20000;

/** @typedef {NonNullable<import('../domain/model.types.js').StateFields['file']>} FileInfo */
/** @typedef {{ file: File, info: FileInfo, limits?: import('../../../core/import-limits.js').ImportLimits }} Source */
/** @typedef {import('../../../core/parser/index.js').ParseResult} Parsed */
/** @typedef {Parameters<typeof parseImportFile>[2]} ParseOptions */
/** @typedef {ReturnType<typeof summarize>} Summary */

/**
 * Die Werte eines Auswahlfelds aus dem Schema (`options.csv.delimiter` …).
 * @param {string} path @returns {string[]}
 */
function valuesAt(path) {
  /** @type {any} */
  let spec = { shape: State.schema.fields };
  for (const part of path.split('.')) spec = spec?.shape?.[part];
  return spec?.kind === 'oneOf' ? spec.values : [];
}

export default createModule({
  descriptor,
  Model: State,
  State: UiState,
  commands: {
    selectSheet: command({
      params: { index: number({ integer: true, min: 0 }) },
      run({ index }) {
        requireIndex('index', index, this.sheets.length, { existing: true });
        setFields(this.model, { activeSheet: index });
      },
    }),
    /** Take a column of the shown sheet as text, or with its detected type again. */
    takeAsText: command({
      params: { column: number({ integer: true, min: 0 }), on: boolean() },
      run({ column, on }) {
        const sheet = clampSheet(this.model.activeSheet, this.sheets.length);
        const columns = this.sheets[sheet]?.columns ?? [];
        requireIndex('column', column, columns.length, { existing: true });
        const others = this.model.textColumns.filter((c) => c.sheet !== sheet || c.column !== column).map((c) => ({ ...c }));
        setFields(this.model, { textColumns: on ? [...others, { sheet, column, name: columns[column].name }] : others });
      },
    }),
  },
  asyncTasks: {
    parse: asyncTask({
      auto: true,
      async run(_args, { signal: taskSignal, progress }) {
        // Die Optionen der akzeptierten Quelle bleiben nach einem Fehler wirksam.
        void this.state.sourceRev;
        const { candidate, accepted, parseOptions, summary } = this.importSources();
        const source = candidate ?? accepted;
        const formatId = source?.info.formatId;
        const acceptedFormat = accepted?.info.formatId;
        const optionsFor = id => id ? { ...this.model.options[id] } : {};
        const acceptedOptions = optionsFor(acceptedFormat);
        const options = formatId === acceptedFormat ? acceptedOptions : optionsFor(formatId);
        const selectedTextColumns = this.model.textColumns.map((c) => ({ ...c }));
        const textColumns = candidate ? [] : selectedTextColumns;
        if (!source) return null;
        const isText = source.info.source === 'text';
        const opts = {
          filename: source.file.name,
          ...options,
          textColumns,
          ...(formatId === 'csv' && isText ? { encoding: 'utf-8' } : {}),
        };
        // Clearing the previous source's text overrides can wake the effect.
        // The accepted file has already been parsed with these empty overrides.
        if (!candidate && sameState(parseOptions, opts)) {
          this.setImportCancelled(false);
          return summary;
        }
        const controller = new AbortController();
        this.trackParse(controller);
        const signal = AbortSignal.any([taskSignal, controller.signal]);
        try {
          await pause(RERUN_DELAY, signal);
          this.setImportCancelled(false);
          if (!formatId) throw userError(this.t('format_unknown'));
          const parsed = await parseImportFile(source.file, formatId, opts, {
            budget: createImportBudget(source.limits ?? {}, { signal }),
            signal,
            onProgress: ({ readBytes, totalBytes }) => {
              if (totalBytes > 0) progress(readBytes / totalBytes);
            },
          });
          signal.throwIfAborted();
          return this.acceptParse(source, parsed, opts, Boolean(candidate));
        } catch (err) {
          taskSignal.throwIfAborted();
          if (controller.signal.aborted) {
            this.rejectParse(candidate, true);
            return summary;
          }
          this.rejectParse(candidate, false);
          if (!formatId) throw err;
          if (isReadOnlyError(err)) throw userError(err.message, { cause: err });
          throw parseFailure(err, this.t, this._ui.i18n.t.bind(this._ui.i18n));
        } finally {
          this.untrackParse(controller);
        }
      },
    }),
    importText: asyncTask({
      params: { text: text(), format: oneOf(['csv', 'json']) },
      async run({ text: content, format }) {
        const file = new File([content], `text.${format}`);
        this.loadSource({ file, info: { name: this.t('textInputName'), size: file.size, formatId: format, source: 'text' } });
        if (!(await this._asyncTaskHost.settle(SETTLE_MS))) throw userError(this.t('parseTimeout'));
        if (this.importSources().accepted?.file !== file) return null;
        const summary = this.parse;
        if (!summary) return null;
        const { sheets } = summary;
        return { sheets: sheets.length, ...nonZero(lossTotals(sheets.flatMap((s) => s.columns))), ...skippedTotals(sheets) };
      },
    }),
    sendToWorksheet: asyncTask({
      async run(_args, { signal }) {
        // Erst das Parsen abwarten: eine eben geänderte Option darf kein altes Ergebnis senden.
        if (!(await this._asyncTaskHost.settle(SETTLE_MS))) throw userError(this.t('parseTimeout'));
        signal.throwIfAborted();
        const { accepted } = this.importSources();
        const sheet = this.shownSheet;
        if (!sheet) return null;
        if (sheet.columns.length === 0) {
          this._ui.notify(this.t('noColumns'), 'warning');
          return null;
        }
        const services = this._ui.services;
        try {
          const storage = globalThis.navigator?.storage;
          await assertImportQuota(importStorageBytes(measureImportData(sheet)), storage?.estimate?.bind(storage));
        } catch (err) {
          if (err instanceof ImportError) throw userError(importErrorText(err, this._ui.i18n), { cause: err });
          throw err;
        }
        signal.throwIfAborted();
        const current = this.importSources();
        if (current.candidate || current.accepted !== accepted || this._asyncTasks.parse.running || this.shownSheet !== sheet) {
          throw userError(this.t('handoverChanged'));
        }
        let write = worksheetWrite()
          .newWorksheet({ name: sheet.name || services.i18n.t('worksheet.defaultSheetName') });
        sheet.columns.forEach((c, i) => {
          write = write.column({ name: c.name || c.shortName || `C${i + 1}`, type: c.type, values: c.values, format: c.format });
        });
        this.setImportCommitting(true);
        let instanceId;
        try {
          ({ instanceId } = await commitWorksheetWrite(services, write.build()));
        } finally {
          this.setImportCommitting(false);
        }
        const totals = lossTotals(sheet.columns);
        const count = sheet.columns.length;
        const withLoss = totals.lost + totals.changed > 0;
        const message = withLoss ? this.t('sentWithLoss', { count, ...totals }) : this.t('sentToWorksheet', { count });
        this._ui.notify(withSkipped(message, sheet.skipped, this.t), withLoss || sheet.skipped ? 'warning' : 'success');
        return { instanceId, ...nonZero(totals), ...skippedTotals([sheet]) };
      },
    }),
  },
  /** @type {import('./state.types.js').DataImportViewFn} */
  view(ctx) {
    /** @type {{ accepted: Source|null, candidate: Source|null, parsed: Parsed|null, parseOptions: ParseOptions|null, summary: Summary|null,
     *   rejected: FileInfo|null, controller: AbortController|null }} */
    const live = {
      get accepted() { return ctx.session.get('importSource') ?? null; },
      set accepted(source) { ctx.session.set('importSource', source); },
      candidate: null, parsed: null, parseOptions: null, summary: null, rejected: null, controller: null,
    };
    const stateOf = vm => vm._ui.agentTransient?.('data-import', () => ({ ...live, candidate: null, controller: null })) ?? live;
    return {
      /** @returns {typeof live} */
      importSources() { return stateOf(this); },
      /** @param {AbortController} controller @returns {void} */
      trackParse(controller) { stateOf(this).controller = controller; },
      /** @param {AbortController} controller @returns {void} */
      untrackParse(controller) {
        const state = stateOf(this);
        if (state.controller === controller) state.controller = null;
      },
      /** @param {Event} event @returns {void} */
      cancelImport(event) {
        live.controller?.abort();
        const root = /** @type {Element|null} */ (event.currentTarget)?.closest('.data-import');
        const picker = /** @type {HTMLElement|null} */ (root?.querySelector('[data-file-drop-open]'));
        picker?.focus();
      },
      /** @param {boolean} cancelled @returns {void} */
      setImportCancelled(cancelled) {
        if (!this._ui.agentTransient) this.state.importCancelled = cancelled;
      },
      /** @param {boolean} committing @returns {void} */
      setImportCommitting(committing) {
        if (!this._ui.agentTransient) this.state.importCommitting = committing;
      },
      /**
       * Publish the preview only after the model has accepted the candidate metadata.
       * @param {Source} source @param {Parsed} parsed @param {ParseOptions} options @param {boolean} newSource
       * @returns {Summary}
       */
      acceptParse(source, parsed, options, newSource) {
        const state = stateOf(this);
        const summary = summarize(parsed);
        if (newSource) {
          const resetTextColumns = this.model.textColumns.length > 0;
          setFields(this.model, { file: source.info, activeSheet: 0, ...(resetTextColumns ? { textColumns: [] } : {}) });
          state.accepted = source;
          state.candidate = null;
        }
        state.parsed = parsed;
        state.parseOptions = options;
        state.summary = summary;
        state.rejected = null;
        if (state === live) this.state.previewRev += 1;
        return summary;
      },
      /** @param {Source|null} candidate @param {boolean} cancelled @returns {void} */
      rejectParse(candidate, cancelled) {
        const state = stateOf(this);
        if (candidate) {
          state.candidate = null;
          state.rejected = cancelled ? null : candidate.info;
        }
        this.setImportCancelled(cancelled);
      },
      /** @param {Source} next @returns {void} */
      loadSource(next) {
        const state = stateOf(this);
        state.candidate = next;
        if (state === live) {
          this.state.sourceRev += 1;
          return;
        }
        const original = live.accepted;
        this._ui.afterAgentCommit('data-import', vm => vm.acceptPreparedSource(original, state, next));
      },
      /**
       * Die bestätigte Eingabe in die tatsächlich eingehängte Ansicht übernehmen.
       * @param {Source|null} original @param {typeof live} prepared @param {Source} attempted
       * @returns {Promise<boolean>|undefined}
       */
      acceptPreparedSource(original, prepared, attempted) {
        if (live.accepted !== original || live.candidate) return;
        live.accepted = prepared.accepted;
        live.parsed = prepared.parsed;
        live.parseOptions = prepared.parseOptions;
        live.summary = prepared.summary;
        live.rejected = null;
        this.state.previewRev += 1;
        if (prepared.accepted === attempted) this.state.sourceRev += 1;
        else this.loadSource(attempted);
        return this._asyncTaskHost.settle(SETTLE_MS);
      },
      /**
       * Eine gewählte oder abgelegte Datei einlesen.
       * @param {File} file @param {Source['limits']} [limits] @returns {void}
       */
      handleFile(file, limits) {
        if (this.state.importCommitting) return;
        const formatId = formatForFilename(file.name)?.id ?? null;
        const extension = file.name.split('.').at(-1).toLowerCase();
        const profile = { ...importLimitProfile(`data.${extension}`), ...limits };
        this.loadSource({ file, info: { name: file.name, size: file.size, formatId, source: 'file' }, limits: profile });
      },
      /**
       * Ein Profil wählen (setzt die CSV-Optionen auf einmal).
       * @param {Event} event @returns {void}
       */
      presetChanged(event) {
        const value = /** @type {HTMLSelectElement} */ (event.target).value;
        /** @type {any} */ (this.model).applyPreset({ preset: value });
      },

      /** Wert für das `accept` der Dateiauswahl. */
      get accept() { return ACCEPT; },
      /**
       * Die Auswahlwerte eines Optionsfelds mit Beschriftung.
       * @param {string} path z. B. `options.csv.delimiter` @returns {Array<{ value: string, label: string }>}
       */
      choices(path) { return valuesAt(path).map((value) => ({ value, label: this.t(OPTION_LABEL_KEYS[value]) })); },
      /**
       * Gilt die Option im aktuellen Format?
       * @param {string} path @returns {boolean}
       */
      shows(path) { return this.activeParams.includes(path); },

      get importStage() {
        if (this.state.importCommitting) return 'committing';
        return this._asyncTasks.parse.running ? 'preparing' : 'idle';
      },
      get importProgress() { return this._asyncTasks.parse.progress === null ? null : Math.round(100 * this._asyncTasks.parse.progress); },
      get importStatusText() {
        if (this.importStage === 'preparing') return this.t('parsing');
        if (this.importStage === 'committing') return this.t('importCommitting');
        if (this._asyncTasks.sendToWorksheet.running) return this.t('checkingQuota');
        if (this.state.importCancelled) return this.t('importCancelled');
        return this.importError ?? '';
      },
      get importError() {
        return this.importStage === 'idle' && !this._asyncTasks.sendToWorksheet.running ? this._asyncTasks.parse.error : null;
      },
      /** Erst nach erfolgreichem Parsing die Dateikarte ersetzen. */
      get displayedFile() {
        const error = this._asyncTasks.parse.error;
        return this.model.file ?? (error ? stateOf(this).rejected : null);
      },
      /** Format der Quelle, für die Dateikarte. */
      get formatLabel() {
        const id = this.displayedFile?.formatId;
        return id ? this.t(`format_${id}`) : this.t('format_unknown');
      },
      /** Größe der Quelle, für die Dateikarte. */
      get fileSizeText() { return this.displayedFile ? fmtBytes(this.displayedFile.size) : ''; },

      /** Die Blätter des letzten Laufs mit Werten; leer ohne Ergebnis. */
      get sheets() {
        void this.state.previewRev;
        return stateOf(this).parsed?.sheets ?? [];
      },
      /** Nummer des gezeigten Blatts, -1 ohne Blätter. */
      get shownIndex() { return clampSheet(this.model.activeSheet, this.sheets.length); },
      /** Das gezeigte Blatt mit Werten, oder null. */
      get shownSheet() { return this.sheets[this.shownIndex] ?? null; },
      /** Mehr als ein Blatt: die Reiter erscheinen. */
      get hasMultipleSheets() { return this.sheets.length > 1; },
      /** Das gezeigte Blatt hat Spalten. */
      get hasColumns() { return (this.shownSheet?.columns.length ?? 0) > 0; },
      /** Kopfzeile der Vorschau: Blätter, Spalten, Zeilen. */
      get previewMeta() {
        const s = this.shownSheet;
        if (!s) return '';
        return [
          this.t('sheetCount', { count: this.sheets.length }),
          this.t('columnCount', { count: s.columns.length }),
          this.t('rowCount', { count: s.rowCount }),
        ].join(' · ');
      },
      /** Reiter je Blatt. */
      get sheetTabs() {
        return this.sheets.map((s) => ({ name: s.name, meta: this.t('columnCount', { count: s.columns.length }) }));
      },
      /**
       * Klasse eines Reiters; der gezeigte ist hervorgehoben.
       * @param {number} i @returns {string}
       */
      sheetTabClass(i) {
        return i === this.shownIndex ? 'data-import__sheet-tab data-import__sheet-tab--active' : 'data-import__sheet-tab';
      },
      /** Columns of the shown sheet whose type drops or changes texts. */
      get lossRows() { return lossRows(this.shownSheet, this.t, this._ui.i18n.getLanguage()); },
      /** @returns {boolean} */
      get hasLoss() { return this.lossRows.length > 0; },
      /** @param {{ name: string }} row @returns {string} name of the checkbox for screen readers */
      asTextLabel(row) { return this.t('lossAsTextOf', { name: row.name }); },
      /** @param {{ column: number }} row @param {Event} event @returns {void} */
      asTextChanged(row, event) {
        const on = /** @type {HTMLInputElement} */ (event.target).checked;
        /** @type {any} */ (this).takeAsText({ column: row.column, on });
      },
      /** What the file holds and the shown sheet does not, a sentence each. */
      get skippedTexts() { return skippedTexts(this.shownSheet?.skipped, this.t); },
      /** @returns {boolean} */
      get hasSkipped() { return this.skippedTexts.length > 0; },
      /** Köpfe der Vorschau. */
      get previewColumns() { return previewColumns(this.shownSheet, this.t); },
      /** Zeilen der Vorschau. */
      get previewRows() { return previewRows(this.shownSheet); },
      /** Zeilen, die die Vorschau nicht zeigt. */
      get moreRowsCount() { return moreRows(this.shownSheet); },
      /** Hinweis auf weitere Zeilen. */
      get moreRowsText() { return this.t('moreRows', { count: this.moreRowsCount }); },
    };
  },
});

