/**
 * D.Mike — Datentransformation: Viewmodel.
 *
 * Transformation, Quellspalte und Parameter je Transformation liegen im
 * Model (domain/model.js). Der auto-Lauf `analysis` liest Spalte und Stand,
 * wartet abbrechbar und rechnet (`analyze`); sein Wert ist das Ergebnis,
 * Original- und transformierte Werte des letzten Laufs liegen in der Closure
 * des `view`-Blocks (Diagramme, Exportkasten, Export, Senden). Der Lauf
 * `toWorksheet` wartet auf das Ende der Rechnung und schickt die Werte als
 * Stapel ans Arbeitsblatt. Hier bleiben Anzeige (Kennwerte, Normalität,
 * λ-Platzhalter und Schieber), Diagrammkonfiguration und der Zielwähler
 * (UI-State `target`). Kommando `copyExport`: Werte in die Zwischenablage.
 */
import { userError } from '../../../core/user-error.js';
import { createModule } from '../../../core/template-module.js';
import { asyncTask, rejectedText } from '../../../core/async-task.js';
import { command, text } from '../../../core/model.js';
import { formatNumber } from '../../../core/number-format.js';
import { columnName } from '../../../core/source-columns.js';
import { worksheetWrite, commitWorksheetWrite } from '../../../core/worksheet-write.js';
import { targetGroups, requireTarget, parseTarget, NEW_COLUMN_ID } from '../../../core/worksheet-targets.js';
import descriptor from '../module.js';
import { State, TARGET_FILTER, sourceValues, sourceCells, sourceKeys, sendTargets } from '../domain/model.js';
import { TRANSFORMS, transformOf } from '../domain/transforms.js';
import { analyze } from '../domain/analyze.js';
import { analyzeShift } from '../domain/shift.js';
import { toRows, exportText, FILE_NAME } from '../io/export.js';
import { UiState } from './state.js';
import { RERUN_DELAY, SETTLE_MS, NEW_WORKSHEET, pause, failureText, statRows, statExportRows, normRow, alphaLine, shiftView, shiftExportRows } from './present.js';

/** @typedef {import('../domain/analyze.js').Result} Result */

export default createModule({
  descriptor,
  Model: State,
  State: UiState,
  history: true,
  /** @type {import('./state.types.js').DataTransformationExports} */
  exports: {
    fileName() { return FILE_NAME; },
    table() {
      const s = this.series;
      return s ? toRows(s.original, s.transformed, [this.t('original'), this.t('transformed')]) : null;
    },
  },
  commands: {
    copyExport: command({
      run() {
        const s = this.series;
        if (!s) throw userError(this.t('nothingToCopy'));
        const clipboard = globalThis.navigator?.clipboard;
        if (!clipboard?.writeText) throw userError(this.t('copyFailed'));
        const copied = this.t('copied');
        const failed = this.t('copyFailed');
        clipboard.writeText(exportText(s.transformed)).then(
          () => this._ui.notify(copied, 'success'),
          (err) => { console.warn('[data-transformation] clipboard', err); this._ui.notify(failed, 'error'); },
        );
      },
    }),
  },
  asyncTasks: {
    /** @returns {Result|null} */
    analysis: asyncTask({
      auto: true,
      async run(_args, { signal }) {
        // Stand vor dem ersten await: Zahlen der Quellspalte, Transformation, Parameter.
        const shift = this.model.currentTF === 'shift' ? this.model.shiftRows : null;
        const values = this.sourceNumbers();
        const cells = shift === null ? values : this.sourceRows();
        const m = { currentTF: this.model.currentTF, params: JSON.parse(JSON.stringify(this.model.params)) };
        await pause(RERUN_DELAY, signal);
        signal.throwIfAborted();
        let out;
        try {
          out = shift === null ? analyze(values, m) : analyzeShift(cells, shift);
        } catch (err) {
          this.keepSeries(null);
          throw userError(failureText(/** @type {Error} */ (err), this._ui.services.i18n.getLanguage(), this.t), { cause: err });
        }
        this.keepSeries(out ? { original: cells, transformed: out.transformed } : null);
        return out ? out.result : null;
      },
    }),
    toWorksheet: asyncTask({
      params: { target: text({ nullable: true }) },
      async run({ target }, { signal }) {
        if (target !== null) requireTarget(target, this.targetOptions());
        const services = this._ui.services;
        // Erst die Rechnung abwarten: eine eben geänderte Eingabe darf keine alten Werte senden.
        if (!(await this._asyncTaskHost.settle(SETTLE_MS))) throw userError(this.t('analysisTimeout'));
        signal.throwIfAborted();
        // The source may have changed while waiting.
        if (target !== null && this.sourceColumns().has(target)) throw userError(this.t('targetIsSource'));
        const s = this.series;
        const result = /** @type {Result|null} */ (this.analysis);
        if (!s || !result) return null;
        const values = [...s.transformed];
        const tfName = this.t(transformOf(result.transform)?.nameKey ?? '');
        const src = this.sourceName();
        const label = result.transform === 'shift' ? `${tfName} ${formatNumber(result.params.rows, services.i18n.getLanguage())}` : tfName;
        const name = src ? `${src} (${label})` : label;
        const sent = this.t('sentToWorksheet');
        let write = worksheetWrite();
        if (target === null) {
          write = write.newWorksheet({ name: services.i18n.t('worksheet.defaultSheetName') }).column({ name, values });
        } else {
          const ref = parseTarget(target);
          write = write.worksheet(ref.instanceId).sheet(ref.sheetId);
          write = ref.columnId === NEW_COLUMN_ID ? write.column({ name, values }) : write.overwrite(ref.columnId, { values });
        }
        const { instanceId } = await commitWorksheetWrite(services, write.build());
        this._ui.notify(sent, 'success');
        return { instanceId };
      },
    }),
  },
  /** @type {import('./state.types.js').DataTransformationViewFn} */
  view(ctx) {
    /** @type {{ original: (number|null)[], transformed: (number|null)[] }|null} Werte des letzten Laufs */
    let kept = null;
    const lang = () => ctx.i18n.getLanguage();
    return {
      /** Die Zahlen der Quellspalte (für den Lauf). @returns {number[]} */
      sourceNumbers() { return sourceValues(ctx.source, this.model.columnRef); },
      /** The source column by row, empty cells as `null` (for the shift). @returns {(number|null)[]} */
      sourceRows() { return sourceCells(ctx.source, this.model.columnRef); },
      /** Der Name der Quellspalte, leer ohne lesbare Spalte. @returns {string} */
      sourceName() { return this.model.columnRef ? (columnName(ctx.source, /** @type {any} */ (this.model.columnRef)) ?? '') : ''; },
      /**
       * Die Werte des letzten Laufs behalten.
       * @param {{ original: (number|null)[], transformed: (number|null)[] }|null} next @returns {void}
       */
      keepSeries(next) { kept = next; },
      /** The source column and those it is calculated from, never a target. @returns {Set<string>} */
      sourceColumns() { return sourceKeys(ctx.source, this.model); },
      /** Die Ziele, die der Lauf annimmt (wie `read().targetColumns`). */
      targetOptions() { return sendTargets(ctx.source, this.model); },

      // ─── Auswahl und Parameter ─────────────────────────────
      /** Die Transformationen in Anzeigereihenfolge. */
      get transforms() { return TRANSFORMS; },
      /** @param {string} id @returns {string} Name */
      tfName(id) { return this.t(transformOf(id)?.nameKey ?? ''); },
      /** @param {string} id @returns {string} Beschreibung */
      tfDesc(id) { return this.t(transformOf(id)?.descKey ?? ''); },
      /** @param {string} id @returns {string} Klasse der Kachel; die gewählte ist hervorgehoben */
      tfOptClass(id) { return id === this.model.currentTF ? 'dt-tf-opt dt-tf-opt--active' : 'dt-tf-opt'; },
      /**
       * Markierung „wirksam“ auf der Kachel, mit der im Box-Cox-Rückfall gerechnet wird.
       * @param {string} id @returns {boolean}
       */
      tfEffective(id) { return this.fallbackActive && id === this.effectiveTF; },
      /** @param {string} id @returns {boolean} ist `id` die wirksame Transformation? */
      isTF(id) { return this.effectiveTF === id; },
      /**
       * Der Parameter, mit dem gerechnet wird: gesetzt oder die Schätzung des
       * letzten Laufs; vor dem ersten Lauf die Vorgabe des Registers.
       * @param {'boxcox'|'yeojohnson'|'johnson_su'|'johnson_sb'} tf @param {string} key @returns {number}
       */
      paramShown(tf, key) {
        const stored = /** @type {Record<string, number|null>} */ (this.model.params[tf])[key];
        if (stored !== null) return stored;
        const r = /** @type {Result|null} */ (this.analysis);
        if (r && r.transform === tf && typeof r.params[key] === 'number') return r.params[key];
        return transformOf(tf)?.params.find((p) => p.key === key)?.default ?? 0;
      },
      /**
       * Platzhalter eines Parameterfelds: die Schätzung (fünf Stellen), solange das Feld leer ist.
       * @param {'boxcox'|'yeojohnson'|'johnson_su'|'johnson_sb'} tf @param {string} key @returns {string}
       */
      paramPlaceholder(tf, key) {
        const stored = /** @type {Record<string, number|null>} */ (this.model.params[tf])[key];
        return stored === null ? formatNumber(Number(this.paramShown(tf, key).toPrecision(5)), lang(), { profile: 'input' }) : '';
      },

      /**
       * Table export of the descriptive statistics table: raw values of the
       * original and transformed series; null without a result.
       * @returns {import('../../../core/table-export/descriptor.js').TableDescriptor|null}
       */
      statsTableExport() {
        const rows = statExportRows(/** @type {Result|null} */ (this.analysis), this.t);
        if (!rows.length) return null;
        return {
          title: this.t('descriptiveStats'),
          columns: [
            { label: this.t('statistic'), type: 'text' },
            { label: this.t('original'), type: 'numeric' },
            { label: this.t('transformed'), type: 'numeric' },
          ],
          rows,
        };
      },

      /**
       * Table export of a shifted column with all its rows; null for the other transformations.
       * @returns {import('../../../core/table-export/descriptor.js').TableDescriptor|null}
       */
      shiftTableExport() {
        if (!this.series || !this.isShifted) return null;
        return {
          title: this.t('shifted'),
          columns: [
            { label: this.t('shiftRow'), type: 'numeric' },
            { label: this.t('original'), type: 'numeric' },
            { label: this.t('shifted'), type: 'numeric' },
          ],
          rows: shiftExportRows(this.series),
        };
      },

      // ─── Ergebnisse ────────────────────────────────────────
      computed: {
        /** Original- und transformierte Werte des letzten Laufs; null ohne Ergebnis. */
        series() { return this.analysis ? kept : null; },
        /** Zeilen der Kennwert-Tabelle. */
        statRows() { return statRows(/** @type {Result|null} */ (this.analysis), lang(), this.t); },
        /** Normalitätszeilen vorher und nachher. */
        norm() {
          const r = /** @type {Result|null} */ (this.analysis);
          return r ? { orig: normRow(r.original, lang(), this.t), trans: normRow(r.transformed, lang(), this.t) } : null;
        },
        /** Text des Exportkastens (wie die Zwischenablage). */
        exportText() { return this.series ? exportText(this.series.transformed) : ''; },
        /** End of the sliders for ξ and λ of Johnson: 100, for larger values the next power of ten. */
        sliderMax() {
          const top = this.sourceNumbers().reduce((m, v) => Math.max(m, Math.abs(v)), 0);
          return top < 100 ? 100 : 10 ** (Math.floor(Math.log10(top)) + 1);
        },
        /** Sentence and first rows of a shifted column; null for the other transformations. */
        shiftPreview() {
          const r = /** @type {Result|null} */ (this.analysis);
          return this.series && r?.transform === 'shift' ? shiftView(this.series, r.params.rows, lang(), this.t) : null;
        },
        /** Die Fehlermeldung des Laufs, leer ohne Fehler. */
        errorText() { return this._asyncTasks.analysis.error ?? ''; },
        /** Box-Cox ist gewählt, gerechnet wird mit Yeo-Johnson. */
        fallbackActive() { return this.model.currentTF === 'boxcox' && this.effectiveTF === 'yeojohnson'; },
        /** Zielwähler: je Blatt seine Spalten außer denen der Quelle und „neue Spalte“. */
        targetGroups() {
          const source = this.sourceColumns();
          return targetGroups(ctx.source, TARGET_FILTER).map((g) => ({
            key: g.newColumnKey,
            label: g.sheetName,
            options: [
              ...g.columns.filter((c) => !source.has(c.key)).map((c) => ({ value: c.key, label: `${c.shortName} ${c.name} (n=${formatNumber(c.valueCount, lang())})` })),
              { value: g.newColumnKey, label: `+ ${ctx.i18n.t('ui.columnPicker.newColumn')}` },
            ],
          }));
        },
        /** Histogramm der Originalwerte. */
        histOrigChart() { return this.series && !this.isShifted ? { data: this.series.original } : null; },
        /** Histogramm der transformierten Werte. */
        histTransChart() { return this.series && !this.isShifted ? { data: this.series.transformed } : null; },
        /** Normalverteilungsplot der Originalwerte. */
        ppOrigChart() { return this.series && !this.isShifted ? { data: this.series.original } : null; },
        /** Normalverteilungsplot der transformierten Werte. */
        ppTransChart() { return this.series && !this.isShifted ? { data: this.series.transformed } : null; },
      },

      /** The result is a shifted column: a preview instead of charts and statistics. */
      get isShifted() { return /** @type {Result|null} */ (this.analysis)?.transform === 'shift'; },
      get hasResults() { return this.series !== null; },
      get alphaLine() { return alphaLine(lang(), this.t); },
      /** @param {'original'|'transformed'} which @returns {string} Beschriftung einer Normalitätszeile */
      normLabel(which) { return `${this.t(which)}:`; },
      get legacyHistOrigKey() { return 'histogram'; },
      get legacyHistTransKey() { return 'histogram#2'; },
      get legacyPpOrigKey() { return 'probability-plot'; },
      get legacyPpTransKey() { return 'probability-plot#2'; },
      get targetPlaceholder() { return ctx.i18n.t('ui.columnPicker.placeholder'); },
      get newWorksheetLabel() { return `+ ${ctx.i18n.t('ui.columnPicker.newWorksheet')}`; },

      /**
       * Sendet die transformierten Werte an das gewählte Ziel und holt das
       * Arbeitsblatt nach vorn; ohne Wahl ein Hinweis. Der API-Client startet den
       * Lauf selbst und wechselt die Ansicht nicht.
       * @returns {Promise<void>}
       */
      async sendToWorksheet() {
        const choice = this.state.target;
        if (!choice) {
          ctx.notify(this.t('selectTarget'), 'warning');
          return;
        }
        const target = choice === NEW_WORKSHEET ? null : choice;
        if (target !== null && this.sourceColumns().has(target)) {
          ctx.notify(this.t('targetIsSource'), 'warning');
          return;
        }
        // Inzwischen gelöscht: Hinweis statt der Prüfmeldung des Laufs.
        if (target !== null && !this.targetOptions().some((o) => o.key === target)) {
          ctx.notify(this.t('targetUnavailable'), 'warning');
          return;
        }
        // Scheitert der Lauf, meldet ihn der Kern (Meldung des Fehlers).
        const out = await this._asyncTaskHost.start('toWorksheet', { target });
        if (out.status === 'rejected') {
          ctx.notify(rejectedText(ctx.i18n, out), 'error');
          return;
        }
        const instanceId = out.status === 'done' ? out.value?.instanceId : null;
        if (instanceId) ctx.eventBus.emit('module:activated', { instanceId });
      },
    };
  },
});
