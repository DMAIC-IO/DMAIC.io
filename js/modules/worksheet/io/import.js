/**
 * D.Mike — Worksheet: file input (io/import.js)
 *
 * Reads a file in any format of the register (`core/parser/index.js`) as sheets
 * whose columns the command `importColumns` takes. The parsers decide the types;
 * `losses` names the texts a type drops or changes.
 */
import { ACCEPT, formatForFilename, parseImportFile } from '../../../core/parser/index.js';

/** `accept` of the file choice and of dropping a file. */
export const IMPORT_ACCEPT = ACCEPT;

/** For CSV the header row is guessed: a first row of numbers is data. */
const OPTIONS = Object.freeze({ csv: { hasHeader: 'auto' } });

/** Codes of the parsers for a file they can read but that holds no data. */
const EMPTY_CODES = new Set(['errCsvEmpty', 'errXlsxEmpty', 'errJsonEmpty', 'errAqdefEmpty']);

/**
 * @typedef {{ name: string, type: string, values: any[], format?: object }} ImportColumn a column for `importColumns`
 * @typedef {{ index: number, name: string, rowCount: number, columns: ImportColumn[],
 *   losses: import('../domain/commands-cells.js').ColumnLoss[], skipped?: import('../../../core/parser/skipped.js').Skipped }} ImportSheet
 *   `index`: position in the file, sheets without data counted; `skipped`: what the
 *   file holds and the sheet does not
 */

/** @param {any} c a column of a parse result @returns {ImportColumn} */
function importColumn(c) {
  const values = c.values.map((/** @type {any} */ v) => (v === undefined || v === '' ? null : v));
  return {
    // Some parsers name a column without a header after its position.
    name: c.name === c.shortName ? '' : c.name ?? '',
    type: values.some((/** @type {any} */ v) => v !== null) ? c.type : 'numeric',
    values,
    ...(c.format ? { format: c.format } : {}),
  };
}

/** @param {any[]} columns of a parse result @returns {import('../domain/commands-cells.js').ColumnLoss[]} */
function lossesOf(columns) {
  return columns.flatMap((c, column) => (c.detected !== undefined || (!c.lost && !c.changed) ? [] : [{
    column, name: c.name || c.shortName, type: c.type,
    ...(c.lost ? { lost: c.lost } : {}), ...(c.changed ? { changed: c.changed } : {}),
  }]));
}

/** @param {string} fileName @returns {string} extension in lower case, without the dot */
export const extensionOf = (fileName) => String(fileName ?? '').split('.').pop()?.toLowerCase() ?? '';

/** @param {string} fileName @returns {boolean} does the register read this file? */
export const canImport = (fileName) => formatForFilename(fileName) !== null;

/**
 * The sheets of a file that hold data. One whose columns were all skipped is
 * kept without columns, so that the import can say why it takes nothing.
 * @param {File} file a file `canImport` accepts
 * @param {Parameters<typeof parseImportFile>[3]} context budget, signal and progress of this read
 * @param {{ textColumns?: import('../../../core/parser/column-types.js').TextColumn[], parse?: typeof parseImportFile }} [opts]
 *   `textColumns`: columns taken as text; `parse`: stands in for the reader where no worker is bundled (tests)
 * @returns {Promise<ImportSheet[]>} empty if the file holds no data
 */
export async function prepareWorksheetImport(file, context, { textColumns = [], parse = parseImportFile } = {}) {
  const format = /** @type {import('../../../core/parser/index.js').Format} */ (formatForFilename(file.name));
  let sheets;
  try {
    ({ sheets } = await parse(file, format, { ...OPTIONS[format.id], textColumns }, context));
  } catch (err) {
    if (EMPTY_CODES.has(/** @type {any} */ (err)?.code)) return [];
    throw err;
  }
  return sheets
    .map((s, index) => ({
      index, name: s.name, rowCount: s.rowCount, columns: s.columns.map(importColumn), losses: lossesOf(s.columns),
      ...(s.skipped ? { skipped: s.skipped } : {}),
    }))
    .filter((s) => s.skipped || (s.rowCount > 0 && s.columns.length > 0));
}
