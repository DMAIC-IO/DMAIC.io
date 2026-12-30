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
import { bytesToText, readZip } from './zip.js';
import { addTableShape, checkFieldChars } from './table-limits.js';

/**
 * @typedef {import('./table-limits.js').ImportBudget} ImportBudget
 * @typedef {{budget?: ImportBudget, signal?: AbortSignal, parseXml?: (text: string) => any}} SpreadsheetContext
 */

/** Format a JS Date in compact ISO; drop trailing midnight time. */
function formatDate(d) {
  if (Number.isNaN(d.getTime())) return null;
  const pad = (n) => String(n).padStart(2, '0');
  const ymd = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  const hms = `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
  return hms === '00:00:00' ? ymd : `${ymd} ${hms}`;
}

/** Convert raw SheetJS values into our internal cell representation. */
function normalize(v) {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (v instanceof Date) return formatDate(v);
  if (typeof v === 'string') return v === '' ? null : v;
  return String(v);
}

const CFB_SIGNATURE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const ODS_CONTENT = 'content.xml';
const partName = (name) => name.replace(/\\/g, '/').toLowerCase();

/**
 * Confirm a spreadsheet container before passing the bytes to SheetJS.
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
      select: name => partName(name) === ODS_CONTENT,
      onEntry: name => {
        const part = partName(name);
        if (names.has(part)) throw new Error('Duplicate spreadsheet package part');
        names.add(part);
      },
    });
    if (names.has('meta-inf/manifest.xml')) {
      const content = [...entries.values()][0];
      if (!content || (extension && extension !== 'ods')) throw new Error('Invalid ODS package');
      checkOdsRepeats(bytesToText(content), budget, parseXml);
      return;
    }
    if (names.has('[content_types].xml') && names.has('xl/workbook.xml')
        && !names.has('objectdata.xml') && !names.has('index/document.iwa')
        && (!extension || extension === 'xlsx' || extension === 'xlsm')) return;
    throw new Error('No spreadsheet parts in ZIP package');
  }
  // XLS files may use the Compound File Binary container or a raw BIFF stream.
  const cfb = CFB_SIGNATURE.every((byte, i) => byte === header[i]);
  const biff = header.length >= 4 && header[0] === 9 && [0, 2, 4, 8].includes(header[1]);
  if ((!extension || extension === 'xls') && (cfb || biff)) return;
  throw new Error('Unrecognized spreadsheet container');
}

/** Read a positive repeat count before the spreadsheet parser expands it. */
function repeatCount(node, name) {
  const matching = Array.from(node.attributes).filter(attr => attr.localName === name);
  if (matching.length === 0) return 1;
  const count = Number(matching[0].value);
  if (matching.length !== 1 || !Number.isSafeInteger(count) || count < 1) throw new Error('Invalid ODS repeat count');
  return count;
}

/** Check the ODS repeat attributes that SheetJS expands while reading. */
function checkOdsRepeats(text, budget, parseXml) {
  // Direct, unbudgeted callers can also use SheetJS in Node. File imports
  // always supply the worker's XML parser.
  if (!parseXml && typeof DOMParser !== 'function' && !budget) return;
  const doc = parseXml
    ? parseXml(text)
    : new DOMParser().parseFromString(text, 'application/xml');
  const office = 'urn:oasis:names:tc:opendocument:xmlns:office:1.0';
  if (doc.documentElement?.localName !== 'document-content' || doc.documentElement.namespaceURI !== office
      || doc.getElementsByTagNameNS(office, 'spreadsheet').length === 0) {
    throw new Error('No spreadsheet in ODS content');
  }
  let expandedCells = 0;
  for (const table of Array.from(doc.getElementsByTagNameNS('*', 'table'))) {
    let rows = 0;
    for (const row of Array.from(table.getElementsByTagNameNS('*', 'table-row'))) {
      const repeat = repeatCount(row, 'number-rows-repeated');
      let columns = 0;
      for (const cell of Array.from(row.childNodes)) {
        if (cell.nodeType !== 1 || !['table-cell', 'covered-table-cell'].includes(cell.localName)) continue;
        const width = repeatCount(cell, 'number-columns-repeated');
        columns += width;
        if (cell.localName !== 'table-cell' || (!cell.hasChildNodes() && !cell.hasAttributeNS(office, 'value-type'))) continue;
        budget?.check('rows', rows + repeat);
        budget?.check('columns', columns);
        expandedCells += repeat * width;
        budget?.check('cells', expandedCells);
        if (budget?.profile.fieldChars !== undefined) {
          let chars = cell.textContent.length;
          for (const spaces of Array.from(cell.getElementsByTagNameNS('*', 's'))) chars += repeatCount(spaces, 'c');
          budget.check('fieldChars', chars);
        }
      }
      rows += repeat;
    }
  }
  for (const spaces of Array.from(doc.getElementsByTagNameNS('*', 's'))) {
    budget?.check('fieldChars', repeatCount(spaces, 'c'));
  }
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
  const XLSX = await ensureXLSX();
  const hasHeader = opts.hasHeader !== false;

  let workbook;
  try {
    await verifySpreadsheet(buffer, opts.filename, context);
    workbook = XLSX.read(buffer, { type: 'array', cellDates: true });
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
    if (!sheet?.['!ref']) continue;
    const range = XLSX.utils.decode_range(sheet['!ref']);
    const height = range.e.r - range.s.r + 1;
    const width = range.e.c - range.s.c + 1;
    if (![range.s.r, range.s.c, height, width].every(Number.isSafeInteger)
        || range.s.r < 0 || range.s.c < 0 || height < 1 || width < 1) {
      throw new Error('Invalid worksheet dimensions');
    }
    addTableShape(budget, height, width);
    checkFieldChars(budget, name);
    if (budget) {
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
    });
  }

  if (sheets.length === 0) {
    throw Object.assign(new Error('No data found in any sheet'), { code: 'errXlsxEmpty' });
  }

  return { format: 'xlsx', sheets };
}
