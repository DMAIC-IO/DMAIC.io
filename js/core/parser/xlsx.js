/**
 * D.Mike — XLSX / XLSM / XLS / ODS Parser (core/parser/xlsx.js)
 *
 * Reads spreadsheet files via SheetJS (core/vendor/xlsx.js).
 * Each sheet in the workbook becomes one entry in the output `sheets[]`,
 * preserving the sheet name from the source file. Column types (numeric/text)
 * come from `typeFileColumn`; cells SheetJS reads as numbers enter it as numbers.
 *
 * Output: see `ParseResult` in index.js.
 */

import { ensureXLSX } from '../export-utils.js';
import { ImportError } from '../import-errors.js';
import { typeFileColumn } from './column-types.js';
import { preflightOds } from './ods-limits.js';
import { readZip } from './zip.js';
import { addTableShape, checkFieldChars } from './table-limits.js';
import { dateText } from './date-text.js';
import { skippedReport } from './skipped.js';

/**
 * @typedef {import('./table-limits.js').ImportBudget} ImportBudget
 * @typedef {{budget?: ImportBudget, signal?: AbortSignal, parseXml?: (text: string) => any}} SpreadsheetContext
 */

/** Convert raw SheetJS values into our internal cell representation. */
function normalize(v) {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (v instanceof Date) return dateText(v);
  if (typeof v === 'string') return v === '' ? null : v;
  return String(v);
}

/**
 * The cells that hold an error instead of a value; `sheet_to_json` leaves them empty.
 * @param {Record<string, any>} sheet of SheetJS, without an order of its cells
 * @param {{ decode_cell: (address: string) => { r: number, c: number } }} utils
 * @returns {import('./skipped.js').ErrorCell[]} row by row
 */
function errorCells(sheet, utils) {
  return Object.keys(sheet)
    .filter((address) => address[0] !== '!' && sheet[address]?.t === 'e')
    .map((address) => ({ at: address, text: String(sheet[address].w ?? '#ERROR'), ...utils.decode_cell(address) }))
    .sort((a, b) => a.r - b.r || a.c - b.c)
    .map(({ at, text }) => ({ at, text }));
}

const CFB_SIGNATURE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const ODS_CONTENT = 'content.xml';
const SPREADSHEET_ML = 'urn:schemas-microsoft-com:office:spreadsheet';
// SheetJS 0.20.3 reads local ZIP names bytewise, folds case on lookup and
// treats "Root Entry/" as its internal container prefix. Require a unique
// relative name so its ODS and OOXML lookups see exactly the validated parts.
/** @param {Uint8Array} bytes */
function sheetPartName(bytes) {
  const name = String.fromCharCode(...bytes).toLowerCase();
  if (!name || name.startsWith('/') || name.startsWith('root entry/')
      || name.includes('\\') || name.includes('//') || bytes.some(byte => byte < 0x20)
      || name.split('/').some(path => path === '.' || path === '..')) {
    throw new Error('Ambiguous spreadsheet package path');
  }
  return name;
}

// SheetJS 0.20.3 matches these tags lexically and expands column formatting
// spans even when cell styles are disabled. Check that work before XLSX.read.
const XLML_COLUMN_TAG = /<!--[\s\S]*?-->|<(\/?)(?:[^\s?><!/:"]*:)?(table|column)(?:\s+[^<>=?"'\s]+="[^"]*?")*\s*\/?>/gi;
// Tokenize every attribute so quoted values are consumed before filtering names.
const XLML_COLUMN_ATTRIBUTE = /\b((?:\w+:)?\w+)=(?:"([^"]*)"|'([^']*)')/g;

/** @param {string} text @param {ImportBudget|undefined} budget */
function checkSpreadsheetMlColumnStyles(text, budget) {
  let inTable = false;
  let width = 0;
  for (const [tag, closing, name] of text.matchAll(XLML_COLUMN_TAG)) {
    if (!name) continue; // comment
    if (name.toLowerCase() === 'table') {
      inTable = !closing && !tag.endsWith('/>');
      width = 0;
    } else if (inTable && !closing) {
      const attributes = { Index: 1, Span: 0 };
      for (const [, qualifiedName, doubleQuoted, singleQuoted] of tag.matchAll(XLML_COLUMN_ATTRIBUTE)) {
        // SheetJS strips prefixes from ordinary attributes and keeps namespace declarations distinct.
        const name = qualifiedName.slice(qualifiedName.indexOf(':') + 1);
        if (!qualifiedName.startsWith('xmlns:') && (name === 'Index' || name === 'Span')) {
          attributes[name] = Number(doubleQuoted ?? singleQuoted);
        }
      }
      const { Index: index, Span: span } = attributes;
      if (!Number.isSafeInteger(index) || index < 1 || !Number.isSafeInteger(span) || span < 0) {
        throw new Error('Invalid SpreadsheetML column index or span');
      }
      width = Math.max(width, (index - 1 || width) + 1) + span;
      budget?.check('columns', width);
      if (!Number.isSafeInteger(width)) throw new Error('Invalid SpreadsheetML column width');
    }
  }
}

/** Check XML bytes and the native SpreadsheetML workbook structure. */
function spreadsheetMlSource(buffer, header, parseXml) {
  const [first, second, third] = header;
  const utf16 = first === 0xff && second === 0xfe;
  const utf8Bom = first === 0xef && second === 0xbb && third === 0xbf;
  if (!utf16 && !utf8Bom && ![0x3c, 0x20, 0x0a, 0x0d].includes(first)) return;

  const text = new TextDecoder(utf16 ? 'utf-16le' : 'utf-8', { fatal: true }).decode(buffer).trimStart();
  if (!text.startsWith('<')) return;
  const doc = parseXml ? parseXml(text) : globalThis.DOMParser && new DOMParser().parseFromString(text, 'application/xml');
  const root = doc?.documentElement;
  if (doc?.doctype || root?.localName !== 'Workbook' || root.namespaceURI !== SPREADSHEET_ML) return;
  for (let child = root.firstChild; child; child = child.nextSibling) {
    if (child.localName === 'Worksheet' && child.namespaceURI === SPREADSHEET_ML) return text;
  }
}

/**
 * Confirm a spreadsheet container before handing it to SheetJS. For
 * SpreadsheetML, pass the validated Unicode text to the workbook reader.
 * @param {ArrayBuffer} buffer
 * @param {string|undefined} filename
 * @param {SpreadsheetContext} context
 */
async function verifySpreadsheet(buffer, filename, { budget, signal, parseXml }) {
  const header = new Uint8Array(buffer, 0, Math.min(buffer.byteLength, 8));
  const extension = /\.([^.]+)$/.exec(filename ?? '')?.[1].toLowerCase();
  if (header[0] === 0x50 && header[1] === 0x4b && header[2] === 3 && header[3] === 4) {
    const names = new Set();
    const entries = await readZip(buffer, {
      budget, signal,
      select: (_name, rawName) => sheetPartName(rawName) === ODS_CONTENT,
      onEntry: (_name, rawName) => {
        const part = sheetPartName(rawName);
        if (names.has(part)) throw new Error('Duplicate spreadsheet package part');
        names.add(part);
      },
    });
    if (names.has('meta-inf/manifest.xml')) {
      const content = entries.values().next().value;
      if (!content || (extension && extension !== 'ods')) throw new Error('Invalid ODS package');
      preflightOds(content, budget, parseXml);
      return;
    }
    // SheetJS resolves the workbook part declared by [Content_Types].xml.
    if (names.has('[content_types].xml')
        && !names.has('objectdata.xml') && !names.has('index/document.iwa')
        && (!extension || extension === 'xlsx' || extension === 'xlsm')) return;
    throw new Error('No spreadsheet parts in ZIP package');
  }
  // XLS files may use the Compound File Binary container or a raw BIFF stream.
  const cfb = CFB_SIGNATURE.every((byte, i) => byte === header[i]);
  const biff = header.length >= 4 && header[0] === 9 && [0, 2, 4, 8].includes(header[1]);
  if ((!extension || extension === 'xls') && (cfb || biff)) return;
  if (extension === 'xls') {
    const xml = spreadsheetMlSource(buffer, header, parseXml);
    if (xml !== undefined) {
      checkSpreadsheetMlColumnStyles(xml, budget);
      return xml;
    }
  }
  throw new Error('Unrecognized spreadsheet container');
}

/**
 * Parse an XLSX/XLSM/XLS/ODS file from an ArrayBuffer.
 *
 * @param {ArrayBuffer} buffer
 * @param {{filename?:string, hasHeader?:boolean, detectTypes?:boolean, textColumns?:import('./column-types.js').TextColumn[]}} [opts]
 *   `detectTypes: false` leaves every cell as SheetJS reads it (column type `text`);
 *   `textColumns`: columns taken as text, `sheet` counts the sheets of the result
 * @param {SpreadsheetContext} [context]
 * @returns {Promise<import('./index.js').ParseResult>}
 */
export async function parseXlsx(buffer, opts = {}, context = {}) {
  const { budget } = context;
  budget?.check('fileBytes', buffer.byteLength);
  const XLSX = await ensureXLSX();
  const hasHeader = opts.hasHeader !== false;

  let workbook;
  try {
    // The buffer-based API also serves callers such as Kano that rely on SheetJS's format detection.
    const xml = budget ? await verifySpreadsheet(buffer, opts.filename, context) : undefined;
    workbook = XLSX.read(xml ?? buffer, { type: xml === undefined ? 'array' : 'string', cellDates: true });
    if (xml !== undefined && workbook.bookType !== 'xlml') throw new Error('Invalid SpreadsheetML workbook');
  } catch (err) {
    if (err instanceof ImportError) throw err;
    throw Object.assign(new Error(`xlsx parse: ${  err.message}`), { code: 'errXlsxParse' });
  }

  const sheetNames = workbook.SheetNames || [];
  if (sheetNames.length === 0) {
    throw Object.assign(new Error('No sheets in workbook'), { code: 'errXlsxEmpty' });
  }

  const sheets = [];
  for (const name of sheetNames) {
    const sheet = workbook.Sheets[name];
    if (!sheet) continue;
    let range;
    if (budget) {
      if (!sheet['!ref']) continue;
      range = XLSX.utils.decode_range(sheet['!ref']);
      const height = range.e.r - range.s.r + 1;
      const width = range.e.c - range.s.c + 1;
      if (![range.s.r, range.s.c, height, width].every(Number.isSafeInteger)
          || range.s.r < 0 || range.s.c < 0 || height < 1 || width < 1) {
        throw new Error('Invalid worksheet dimensions');
      }
      addTableShape(budget, height, width);
      checkFieldChars(budget, name);
      for (const address in sheet) {
        if (address[0] !== '!' && Object.hasOwn(sheet, address)) checkFieldChars(budget, sheet[address]?.v);
      }
    }

    const rows = XLSX.utils.sheet_to_json(sheet, {
      range,
      header: 1,
      defval: null,
      blankrows: false,
      raw: true,
    });

    if (!rows.length) continue;

    let colCount = 0;
    for (const r of rows) if (r.length > colCount) colCount = r.length;
    if (colCount === 0) continue;

    const headerRow = hasHeader ? rows[0] : null;
    const dataRows = hasHeader ? rows.slice(1) : rows;

    const columns = [];
    for (let c = 0; c < colCount; c++) {
      const rawHeader = headerRow && headerRow[c] != null
        ? String(headerRow[c]).trim()
        : '';
      const colName = rawHeader || `C${c + 1}`;
      const rawValues = dataRows.map((r) =>
        normalize(c < r.length ? r[c] : null)
      );
      const at = { sheet: sheets.length, column: c, name: colName };
      columns.push({ name: colName, shortName: `C${c + 1}`, ...typeFileColumn(rawValues, at, opts) });
    }

    if (columns.length === 0) continue;
    sheets.push({
      name,
      rowCount: dataRows.length,
      columns,
      ...skippedReport({ cells: errorCells(sheet, XLSX.utils) }),
    });
  }

  if (sheets.length === 0) {
    throw Object.assign(new Error('No data found in any sheet'), { code: 'errXlsxEmpty' });
  }

  return { format: 'xlsx', sheets };
}
