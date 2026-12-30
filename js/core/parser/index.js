/**
 * Formatregister der Datenparser.
 *
 * Jeder Eintrag nennt Kennung, Dateiendungen, das Schema seiner Optionen
 * (`null`, wenn es keine gibt) und die Parsefunktion.
 */
import { object, oneOf, boolean } from '../model.js';
import { ImportError } from '../import-errors.js';
import { IMPORT_WORKER_URL, scriptUrl } from '../service-worker.js';
import { parseCsv, parseCsvFile, CSV_OPTIONS } from './csv.js';
import { parseMpx } from './mpx.js';
import { parseXlsx } from './xlsx.js';
import { parseJson } from './json.js';
import { parseAqdef } from './aqdef.js';
import { runImportWorker } from './import-worker-client.js';

/**
 * Ergebnis eines Parsers.
 *
 * @typedef {object} ParseResult
 * @property {'mpx'|'csv'|'xlsx'|'json'|'aqdef'} format  Format der Quelle
 * @property {Array<{
 *   name: string,
 *   rowCount: number,
 *   columns: Array<{ name: string, shortName: string, type: string, values: any[], format?: object,
 *     detected?: string, lost?: import('./column-types.js').LostTexts, changed?: import('./column-types.js').ChangedTexts }>
 * }>} sheets  die gelesenen Blätter; `type` ist ein Schlüssel aus `COLUMN_TYPES`;
 *   `lost`, `changed` and `detected` as in `TypedColumn`
 */

/**
 * @typedef {object} Format
 * @property {'mpx'|'csv'|'xlsx'|'json'|'aqdef'} id  Kennung
 * @property {string[]} extensions  Dateiendungen ohne Punkt, kleingeschrieben
 * @property {object|null} options  Schema der Optionen (`object({...})`) oder `null`
 * @property {(input: ArrayBuffer, opts?: object) => Promise<ParseResult>} parse  liest die Bytes
 * @property {typeof parseCsvFile} [parseFile] liest eine Datei mit einem Importbudget
 */

/** @type {Format[]} */
export const FORMATS = [
  { id: 'mpx', extensions: ['mpx'], options: null, parse: parseMpx },
  { id: 'csv', extensions: ['csv', 'tsv', 'txt'], options: CSV_OPTIONS, parse: parseCsv, parseFile: parseCsvFile },
  {
    id: 'xlsx',
    extensions: ['xlsx', 'xlsm', 'xls', 'ods'],
    options: object({ hasHeader: boolean({ default: true }) }),
    parse: parseXlsx,
  },
  { id: 'json', extensions: ['json', 'ndjson', 'jsonl'], options: null, parse: parseJson },
  {
    id: 'aqdef',
    extensions: ['dfq', 'dfd', 'dfx'],
    options: object({
      encoding: oneOf(['windows-1252', 'iso-8859-1', 'utf-8'], { default: 'windows-1252' }),
    }),
    parse: parseAqdef,
  },
];

/** Wert für das `accept`-Attribut einer Dateiauswahl, z. B. `.mpx,.csv,…`. */
export const ACCEPT = `.${FORMATS.flatMap(f => f.extensions).join(',.')}`;

/** Formate, die sich als Text einlesen lassen. */
export const TEXT_FORMATS = ['csv', 'json'];

/**
 * Das Format zu einem Dateinamen, nach der Endung.
 *
 * @param {string} name Dateiname
 * @returns {Format|null} `null` bei unbekannter oder fehlender Endung
 */
export function formatForFilename(name) {
  const m = /\.([^.]+)$/.exec(name || '');
  if (!m) return null;
  const ext = m[1].toLowerCase();
  return FORMATS.find(f => f.extensions.includes(ext)) || null;
}

/**
 * Prepare a table from a file, using streaming CSV or a single-use worker for
 * the formats that need to materialize their input.
 * @param {File} file
 * @param {Format|Format['id']} format registry entry or ID
 * @param {Parameters<typeof parseCsvFile>[1]} opts
 * @param {Parameters<typeof parseCsvFile>[2]} context
 * @returns {Promise<ParseResult>}
 */
export async function parseImportFile(file, format, opts = {}, { budget, signal, onProgress }) {
  if (signal?.aborted) throw new ImportError('cancelled');
  budget.check('fileBytes', file.size);
  const id = typeof format === 'string' ? format : format.id;
  const entry = FORMATS.find(f => f.id === id);
  if (!entry) throw new Error('Unknown import format');
  const options = { ...opts, filename: opts.filename ?? file.name };
  if (entry.parseFile) return entry.parseFile(file, options, { budget, signal, onProgress });
  const { filename, hasHeader, encoding, detectTypes } = options;
  const textColumns = options.textColumns?.map(({ sheet, column, name }) => ({ sheet, column, name }));
  if (!IMPORT_WORKER_URL || typeof Worker !== 'function') throw new Error('The import worker is unavailable');
  const worker = new Worker(scriptUrl(IMPORT_WORKER_URL, globalThis.trustedTypes));
  return runImportWorker(worker, { file, format: id, opts: { filename, hasHeader, encoding, detectTypes, textColumns },
    profile: budget.profile }, { signal, onProgress });
}
