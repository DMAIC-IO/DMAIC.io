/**
 * D.Mike — Datenimport: Viewmodel.
 *
 * Die Bytes der gewählten Quelle und das volle Parse-Ergebnis leben in der
 * Closure des `view`-Blocks, nicht im Zustand. Der auto-Lauf `parse` liest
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
import { FORMATS, ACCEPT, formatForFilename } from '../../../core/parser/index.js';
import { lossTotals, nonZero } from '../../../core/parser/type-loss.js';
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
        requireIndex('index', index, this.parse?.sheets.length ?? 0, { existing: true });
        setFields(this.model, { activeSheet: index });
      },
    }),
    /** Take a column of the shown sheet as text, or with its detected type again. */
    takeAsText: command({
      params: { column: number({ integer: true, min: 0 }), on: boolean() },
      run({ column, on }) {
        const sheet = clampSheet(this.model.activeSheet, this.parse?.sheets.length ?? 0);
        const columns = this.parse?.sheets[sheet]?.columns ?? [];
        requireIndex('column', column, columns.length, { existing: true });
        const others = this.model.textColumns.filter((c) => c.sheet !== sheet || c.column !== column).map((c) => ({ ...c }));
        setFields(this.model, { textColumns: on ? [...others, { sheet, column, name: columns[column].name }] : others });
      },
    }),
  },
  asyncTasks: {
    parse: asyncTask({
      auto: true,
      async run(_args, { signal }) {
        // Stand vor dem ersten await: Quelle, Datei und nur die Optionen des aktiven Formats.
        void this.state.sourceRev;
        const file = this.model.file ? { ...this.model.file } : null;
        const formatId = file?.formatId ?? null;
        const own = formatId ? this.model.options[formatId] : null;
        const options = own ? { ...own } : {};
        const textColumns = this.model.textColumns.map((c) => ({ ...c }));
        const source = this.sourceOf();
        if (!source || !file) {
          this.keepParsed(null);
          return null;
        }
        await pause(RERUN_DELAY, signal);
        const tApp = (key) => this._ui.i18n.t(key);
        if (source.error) throw parseFailure(source.error, this.t, tApp);
        const fmt = FORMATS.find((f) => f.id === formatId);
        if (!fmt) throw userError(this.t('format_unknown'));
        const isText = file.source === 'text';
        const opts = {
          filename: isText ? `text.${fmt.id}` : file.name,
          ...options,
          textColumns,
          ...(fmt.id === 'csv' && isText ? { encoding: 'utf-8' } : {}),
        };
        let parsed;
        try {
          parsed = await fmt.parse(source.buffer, opts);
        } catch (err) {
          signal.throwIfAborted();
          this.keepParsed(null);
          throw parseFailure(err, this.t, tApp);
        }
        // Ein abgelöster Lauf darf sein Ergebnis nicht mehr zeigen.
        signal.throwIfAborted();
        this.keepParsed(parsed);
        return summarize(parsed);
      },
    }),
    importText: asyncTask({
      params: { text: text(), format: oneOf(['csv', 'json']) },
      async run({ text: content, format }) {
        const buffer = new TextEncoder().encode(content).buffer;
        this.loadSource({ buffer }, { name: this.t('textInputName'), size: buffer.byteLength, formatId: format, source: 'text' });
        if (!(await this._asyncTaskHost.settle(SETTLE_MS))) throw userError(this.t('parseTimeout'));
        const summary = this.parse;
        return summary ? { sheets: summary.sheets.length, ...nonZero(lossTotals(summary.sheets.flatMap((s) => s.columns))) } : null;
      },
    }),
    sendToWorksheet: asyncTask({
      async run(_args, { signal }) {
        // Erst das Parsen abwarten: eine eben geänderte Option darf kein altes Ergebnis senden.
        if (!(await this._asyncTaskHost.settle(SETTLE_MS))) throw userError(this.t('parseTimeout'));
        signal.throwIfAborted();
        const sheet = this.shownSheet;
        if (!sheet) return null;
        if (sheet.columns.length === 0) {
          this._ui.notify(this.t('noColumns'), 'warning');
          return null;
        }
        const services = this._ui.services;
        let write = worksheetWrite()
          .newWorksheet({ name: sheet.name || services.i18n.t('worksheet.defaultSheetName') });
        sheet.columns.forEach((c, i) => {
          write = write.column({ name: c.name || c.shortName || `C${i + 1}`, type: c.type, values: c.values, format: c.format });
        });
        const { instanceId } = await commitWorksheetWrite(services, write.build());
        const totals = lossTotals(sheet.columns);
        const count = sheet.columns.length;
        if (totals.lost + totals.changed > 0) this._ui.notify(this.t('sentWithLoss', { count, ...totals }), 'warning');
        else this._ui.notify(this.t('sentToWorksheet', { count }), 'success');
        return { instanceId, ...nonZero(totals) };
      },
    }),
  },
  /** @type {import('./state.types.js').DataImportViewFn} */
  view() {
    /** @type {{ source: { buffer: ArrayBuffer|null, error?: unknown }|null,
     *   parsed: import('../../../core/parser/index.js').ParseResult|null }} */
    const live = { source: null, parsed: null };
    const stateOf = vm => vm._ui.agentTransient?.('data-import', () => ({ ...live })) ?? live;
    return {
      /** Die Quelle des Laufs `parse`. @returns {{ buffer: ArrayBuffer|null, error?: unknown }|null} */
      sourceOf() { return stateOf(this).source; },
      /** Das volle Ergebnis des Laufs `parse` behalten. @param {any} next @returns {void} */
      keepParsed(next) { stateOf(this).parsed = next; },
      /**
       * Eine neue Quelle übernehmen: Beschreibung ins Model, erstes Blatt, keine Spalte als Text, Lauf neu.
       * @param {{ buffer: ArrayBuffer|null, error?: unknown }} next
       * @param {{ name: string, size: number, formatId: any, source: 'file'|'text' }} file
       * @returns {void}
       */
      loadSource(next, file) {
        const state = stateOf(this);
        state.source = next;
        state.parsed = null;
        setFields(this.model, { file, activeSheet: 0, textColumns: [] });
        if (state === live) {
          this.state.sourceRev = this.state.sourceRev + 1;
          return;
        }
        const original = live.source;
        this._ui.afterAgentCommit('data-import', vm => vm.acceptPreparedSource(original, state));
      },
      /**
       * Die bestätigte Eingabe in die tatsächlich eingehängte Ansicht übernehmen.
       * @param {typeof live.source} original @param {typeof live} prepared
       * @returns {Promise<boolean>|undefined}
       */
      acceptPreparedSource(original, prepared) {
        if (live.source !== original) return;
        live.source = prepared.source;
        live.parsed = prepared.parsed;
        this.state.sourceRev = this.state.sourceRev + 1;
        return this._asyncTaskHost.settle(SETTLE_MS);
      },
      /**
       * Eine gewählte oder abgelegte Datei einlesen.
       * @param {File} file @returns {Promise<void>}
       */
      async handleFile(file) {
        const fmt = formatForFilename(file.name);
        /** @type {{ buffer: ArrayBuffer|null, error?: unknown }} */
        let next;
        try {
          next = { buffer: fmt ? await file.arrayBuffer() : null };
        } catch (error) {
          next = { buffer: null, error };
        }
        this.loadSource(next, { name: file.name, size: file.size, formatId: fmt ? fmt.id : null, source: 'file' });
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

      /** Format der Quelle, für die Dateikarte. */
      get formatLabel() {
        const id = this.model.file?.formatId;
        return id ? this.t(`format_${id}`) : this.t('format_unknown');
      },
      /** Größe der Quelle, für die Dateikarte. */
      get fileSizeText() { return this.model.file ? fmtBytes(this.model.file.size) : ''; },

      /** Die Blätter des letzten Laufs mit Werten; leer ohne Ergebnis. */
      get sheets() { return this.parse ? stateOf(this).parsed?.sheets ?? [] : []; },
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

