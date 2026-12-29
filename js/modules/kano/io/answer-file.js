/**
 * D.Mike — Kano: reading a survey file (io/answer-file.js)
 *
 * CSV and spreadsheets through the parsers of the core, without their type
 * detection: a column of numbers would lose an answer like „keine Angabe“.
 */
import { FORMATS, formatForFilename } from '../../../core/parser/index.js';

/** @typedef {import('../domain/import/proposal.js').Table} Table */

const READABLE = FORMATS.filter((f) => f.id === 'csv' || f.id === 'xlsx');

/** Value for the `accept` attribute of the file choice. */
export const ANSWER_FILE_ACCEPT = READABLE.flatMap((f) => f.extensions).map((x) => `.${x}`).join(',');

/**
 * Encoding of a text file: UTF-16 by its byte order mark, UTF-8 if the bytes
 * are valid, else the Western European one Excel writes.
 * @param {ArrayBuffer} buffer @returns {string}
 */
function encodingOf(buffer) {
  const [a, b] = new Uint8Array(buffer, 0, Math.min(2, buffer.byteLength));
  if (a === 0xff && b === 0xfe) return 'utf-16le';
  if (a === 0xfe && b === 0xff) return 'utf-16be';
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(buffer);
    return 'utf-8';
  } catch {
    return 'windows-1252';
  }
}

/** @param {unknown} v @returns {string|null} */
const cellText = (v) => (v === null || v === undefined ? null : String(v).trim() || null);

/**
 * The tables of a survey file; the first row holds the names of the columns.
 * @param {{ name: string, arrayBuffer: () => Promise<ArrayBuffer> }} file
 * @returns {Promise<Table[]>} the sheets with at least one row of answers; empty if there is none
 * @throws {Error} with `code` `unsupported` for another kind of file, else the error of the parser
 */
export async function readAnswerFile(file) {
  const format = formatForFilename(file.name);
  if (!format || !READABLE.includes(format)) throw Object.assign(new Error('unsupported file'), { code: 'unsupported' });
  const buffer = await file.arrayBuffer();
  const { sheets } = await format.parse(buffer, {
    detectTypes: false, filename: file.name, ...(format.id === 'csv' ? { encoding: encodingOf(buffer) } : {}),
  });
  return sheets.filter((s) => s.rowCount > 0).map((s) => ({
    name: s.name,
    rowCount: s.rowCount,
    columns: s.columns.map((c, index) => ({ index, name: c.name || c.shortName, cells: c.values.map(cellText) })),
  }));
}
