/**
 * D.Mike — Datenimport: Anzeige und Lauf (rein, ohne DOM).
 *
 * Größe der Datei, Meldung eines Parse-Fehlers, Zusammenfassung eines
 * Parse-Ergebnisses für die Lesefläche, Vorschau-Zeilen und Beschriftungen
 * der Spaltentypen und Auswahlwerte.
 */
import { userError } from '../../../core/user-error.js';
import { ChunkLoadError } from '../../../core/chunks.js';
import { ImportError, importErrorText } from '../../../core/import-file.js';
import { lossLists } from '../../../core/parser/type-loss.js';

/** Wartezeit vor dem Parsen: eine schnelle Folge von Änderungen parst einmal. */
export const RERUN_DELAY = 120;

/** Zeilen der Vorschau. */
export const PREVIEW_ROWS = 20;

/** Textschlüssel je Spaltentyp. */
const TYPE_LABEL_KEYS = {
  numeric: 'typeNumeric', text: 'typeText', date: 'typeDate', time: 'typeTime',
  currency: 'typeCurrency', percent: 'typePercent', binary: 'typeBinary',
};

/** Textschlüssel je Auswahlwert der Optionen. */
export const OPTION_LABEL_KEYS = {
  generic: 'csv_preset_generic', 'zeiss-calypso': 'csv_preset_zeiss_calypso',
  'hexagon-pcdmis': 'csv_preset_hexagon_pcdmis', 'mitutoyo-measurlink': 'csv_preset_mitutoyo_measurlink',
  auto: 'delim_auto', comma: 'delim_comma', semicolon: 'delim_semicolon', tab: 'delim_tab', pipe: 'delim_pipe',
  'utf-8': 'enc_utf8', 'windows-1252': 'enc_windows1252', 'iso-8859-1': 'enc_latin1',
};

/** @typedef {(key: string, params?: object) => string} Translate */

/**
 * Abbrechbare Pause.
 * @param {number} ms @param {AbortSignal} signal @returns {Promise<void>}
 */
export function pause(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal.aborted) { reject(signal.reason); return; }
    const timer = setTimeout(() => { signal.removeEventListener('abort', onAbort); resolve(); }, ms);
    function onAbort() { clearTimeout(timer); reject(signal.reason); }
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Größe für die Dateikarte: Byte, KB mit einer, MB mit zwei Nachkommastellen.
 * @param {number|null|undefined} n Byte @returns {string}
 */
export function fmtBytes(n) {
  if (n == null) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Die Meldung zu einem Parse-Fehler. Ein gescheitertes Nachladen bekommt die
 * übersetzte Meldung der App, ein Fehler mit Code dessen Text, sonst der
 * allgemeine Satz `parseErrorDetail`.
 * @param {*} err der geworfene Wert
 * @param {Translate} t Übersetzer des Moduls
 * @param {Translate} tApp Übersetzer der App
 * @returns {string}
 */
export function parseErrorMessage(err, t, tApp) {
  if (err instanceof ChunkLoadError) return tApp('app.chunkLoadFailed');
  if (err instanceof ImportError) return importErrorText(err, { t: tApp });
  const code = err && err.code;
  if (code) return t(code);
  return t('parseErrorDetail');
}

/**
 * The error a parse ends with: translated for the user, precise for API clients.
 * @param {*} err der geworfene Wert
 * @param {Translate} t Übersetzer des Moduls
 * @param {Translate} tApp Übersetzer der App
 * @returns {Error}
 */
export const parseFailure = (err, t, tApp) => userError(parseErrorMessage(err, t, tApp), { cause: err, message: err?.message || String(err) });

/**
 * A column of a parse result.
 * @typedef {{ name: string, shortName?: string } & Pick<import('../../../core/parser/column-types.js').TypedColumn, 'type'|'detected'|'lost'|'changed'>} ParsedColumn
 * @typedef {{ name: string, rowCount: number, columns: ParsedColumn[], skipped?: import('../../../core/parser/skipped.js').Skipped }} ParsedSheet
 */

/**
 * Die Zusammenfassung eines Parse-Ergebnisses, ohne Werte. A column names the
 * texts its type drops or changes, and for one taken as text the detected type;
 * a sheet names the columns and rows of the file it left out.
 * @param {{ format: string, sheets: ParsedSheet[] }} parsed
 * @returns {{ format: string, sheets: ParsedSheet[] }}
 */
export function summarize(parsed) {
  return {
    format: parsed.format,
    sheets: parsed.sheets.map((s) => ({
      name: s.name,
      rowCount: s.rowCount,
      columns: s.columns.map((c) => ({
        name: c.name || c.shortName || '',
        type: c.type,
        ...(c.detected ? { detected: c.detected } : {}),
        ...(c.lost ? { lost: c.lost } : {}),
        ...(c.changed ? { changed: c.changed } : {}),
      })),
      ...(s.skipped ? { skipped: s.skipped } : {}),
    })),
  };
}

/**
 * Nummer des gezeigten Blatts: das gewählte, auf das letzte Blatt geklemmt.
 * @param {number} wanted gespeichertes `activeSheet` @param {number} count Blattzahl
 * @returns {number} -1 ohne Blätter
 */
export function clampSheet(wanted, count) {
  if (count <= 0) return -1;
  return Math.min(Math.max(0, wanted), count - 1);
}

/**
 * Beschriftung eines Spaltentyps.
 * @param {string} type Schlüssel aus `COLUMN_TYPES` @param {Translate} t @returns {string}
 */
export function typeLabel(type, t) {
  return t(TYPE_LABEL_KEYS[type] ?? 'typeText');
}

/**
 * Köpfe der Vorschau.
 * @param {{ columns: Array<{ name: string, shortName?: string, type: string }> }|null} sheet
 * @param {Translate} t
 * @returns {Array<{ name: string, typeLabel: string }>}
 */
export function previewColumns(sheet, t) {
  if (!sheet) return [];
  return sheet.columns.map((c) => ({ name: c.name || c.shortName || '', typeLabel: typeLabel(c.type, t) }));
}

/**
 * The columns whose type drops or changes texts, for the choice above the preview.
 * @param {{ columns: ParsedColumn[] }|null} sheet
 * @param {Translate} t
 * @param {string} lang
 * @returns {Array<{ column: number, name: string, typeLabel: string, asText: boolean, lost: string, changed: string }>}
 */
export function lossRows(sheet, t, lang) {
  return (sheet?.columns ?? []).flatMap((c, column) => {
    if (!c.lost && !c.changed) return [];
    const lists = lossLists(c, t, lang);
    return [{
      column,
      name: c.name || c.shortName || '',
      typeLabel: typeLabel(c.detected ?? c.type, t),
      asText: c.detected !== undefined,
      lost: c.lost ? t('lossLost', { n: c.lost.count, list: lists.lost }) : '',
      changed: c.changed ? t('lossChanged', { n: c.changed.count, list: lists.changed }) : '',
    }];
  });
}

/** Zahlenartige Typen: rechtsbündig in der Vorschau. */
const NUMERIC_TYPES = new Set(['numeric']);

/**
 * Zeilen der Vorschau: höchstens `PREVIEW_ROWS`, leere Zellen als Punkt.
 * @param {{ rowCount: number, columns: Array<{ type: string, values: any[] }> }|null} sheet
 * @returns {Array<Array<{ cls: string, text: string }>>}
 */
export function previewRows(sheet) {
  if (!sheet) return [];
  const rows = [];
  const shown = Math.min(PREVIEW_ROWS, sheet.rowCount);
  for (let r = 0; r < shown; r++) {
    rows.push(sheet.columns.map((c) => {
      const v = c.values[r];
      if (v == null) return { cls: 'data-import__cell--null', text: '·' };
      return { cls: NUMERIC_TYPES.has(c.type) ? 'data-import__cell--num' : '', text: String(v) };
    }));
  }
  return rows;
}

/**
 * Zeilen, die die Vorschau nicht mehr zeigt.
 * @param {{ rowCount: number }|null} sheet @returns {number}
 */
export function moreRows(sheet) {
  if (!sheet) return 0;
  return Math.max(0, sheet.rowCount - Math.min(PREVIEW_ROWS, sheet.rowCount));
}
