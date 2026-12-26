/**
 * D.Mike — XLSX / XLSM / XLS / ODS Parser (core/parser/xlsx.js)
 *
 * Reads spreadsheet files via SheetJS (core/vendor/xlsx.js).
 * Each sheet in the workbook becomes one entry in the output `sheets[]`,
 * preserving the sheet name from the source file. Column types (numeric/text)
 * come from `detectColumnType`; cells SheetJS reads as numbers enter it as numbers.
 *
 * Output: see `ParseResult` in index.js.
 */

import { detectColumnType } from './column-types.js';
import { ensureXLSX } from '../export-utils.js';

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

/**
 * Parse an XLSX/XLSM/XLS/ODS file from an ArrayBuffer.
 *
 * @param {ArrayBuffer} buffer
 * @param {{hasHeader?:boolean, detectTypes?:boolean}} [opts]
 *   `detectTypes: false` leaves every cell as SheetJS reads it (column type `text`)
 * @returns {Promise<import('./index.js').ParseResult>}
 */
export async function parseXlsx(buffer, opts = {}) {
  const XLSX = await ensureXLSX();
  const hasHeader = opts.hasHeader !== false;

  let workbook;
  try {
    workbook = XLSX.read(buffer, { type: 'array', cellDates: true });
  } catch (err) {
    const e = new Error(`xlsx parse: ${  err.message}`);
    e.code = 'errXlsxParse';
    throw e;
  }

  const sheetNames = workbook.SheetNames || [];
  if (sheetNames.length === 0) {
    const e = new Error('No sheets in workbook');
    e.code = 'errXlsxEmpty';
    throw e;
  }

  const sheets = [];
  for (const name of sheetNames) {
    const sheet = workbook.Sheets[name];
    if (!sheet) continue;

    const rows = XLSX.utils.sheet_to_json(sheet, {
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
      const detected = (opts.detectTypes === false ? null : detectColumnType(rawValues)) ?? { type: 'text', values: rawValues, format: {} };
      columns.push({
        name: colName,
        shortName: `C${c + 1}`,
        type: detected.type,
        values: detected.values,
        format: detected.format,
      });
    }

    if (columns.length === 0) continue;
    sheets.push({
      name,
      rowCount: dataRows.length,
      columns,
    });
  }

  if (sheets.length === 0) {
    const e = new Error('No data found in any sheet');
    e.code = 'errXlsxEmpty';
    throw e;
  }

  return { format: 'xlsx', sheets };
}
