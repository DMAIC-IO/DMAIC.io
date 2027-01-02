/**
 * D.Mike — Q-DAS AQDEF Parser (core/parser/aqdef.js)
 *
 * AQDEF (Advanced Quality Data Exchange Format, Q-DAS) is the de-facto
 * standard for SPC and measurement data in DACH industry (Bosch, Daimler,
 * VW, ZF, Continental, …). Files use the extensions `.dfq` (combined
 * definition + data), `.dfd` (definition only), or `.dfx` (data only).
 *
 * The format is line-oriented plain text with "K-Schlüssel" (K-keys):
 *
 *   K<key>[/<charIdx>] <value>
 *
 * where `charIdx` (1-based) refers to one of the characteristics defined
 * in the file. Important keys this parser uses:
 *
 *   K0100        — number of characteristics
 *   K1001/n      — part order / charge (sheet name fallback)
 *   K1002/n      — part description (sheet name fallback)
 *   K2001/n      — characteristic number / code  (column-name fallback)
 *   K2002/n      — characteristic description    (column name, preferred)
 *   K2142/n      — unit (currently informational only)
 *   K0001/n VAL  — single measurement value for characteristic n
 *   K0002/n VAL  — attribute / count value for characteristic n
 *
 * After the metadata block, files often contain a compact data section
 * with one row per measurement and values separated by `;`, `\t`, space,
 * `|`, or `,`. We auto-detect the delimiter against the known number of
 * characteristics and distribute values left-to-right. With a single
 * characteristic there is no delimiter: a line that is one number is a value.
 *
 * Output: see `ParseResult` in index.js.
 */

import { typeFileColumn } from './column-types.js';
import { addTableShape, checkFieldChars } from './table-limits.js';
import { skippedReport } from './skipped.js';

/** @typedef {import('./table-limits.js').ImportBudget} ImportBudget */

/** Decode buffer with fallback. */
function decode(buffer, encoding) {
  try {
    return new TextDecoder(encoding, { fatal: false }).decode(buffer);
  } catch {
    return new TextDecoder('windows-1252').decode(buffer);
  }
}

function stripBom(s) {
  return s.charCodeAt(0) === 0xfeff ? s.slice(1) : s;
}

function basename(filename) {
  if (!filename) return 'AQDEF';
  const noPath = filename.replace(/^.*[\\/]/, '');
  return noPath.replace(/\.[^.]+$/, '') || noPath;
}

const KEY_RE = /^K(\d{4})(?:\/(\d+))?\s+(.*)$/;

/** A key other than a measured value: without a value there is nothing to lose. */
const METADATA_RE = /^K(?!000[12])\d{4}/;

const DATA_DELIMITER_CANDIDATES = ['\t', ';', '|', ',', /\s+/];

/** German decimal comma is common in AQDEF — accept both. */
function parseNumber(s) {
  if (s == null) return null;
  const trimmed = String(s).trim();
  if (!trimmed) return null;
  const norm = trimmed.replace(',', '.');
  const n = Number(norm);
  return Number.isFinite(n) ? n : null;
}

/** Find the row delimiter that splits the most lines into exactly `expected` tokens. */
function pickDelimiter(lines, expected) {
  if (expected <= 1) return null;
  let best = { delim: null, hits: 0 };
  for (const delim of DATA_DELIMITER_CANDIDATES) {
    let hits = 0;
    for (const line of lines) {
      const parts = typeof delim === 'string'
        ? line.split(delim)
        : line.trim().split(delim);
      if (parts.length === expected) hits++;
    }
    if (hits > best.hits) best = { delim, hits };
  }
  return best.hits > 0 ? best.delim : null;
}

function splitRow(line, delim) {
  return typeof delim === 'string' ? line.split(delim) : line.trim().split(delim);
}

/**
 * The fields of a compact data row. A single characteristic takes only a
 * number: without a delimiter any other line could be a remark.
 */
function rowFields(line, delim, expected) {
  if (expected === 1) return parseNumber(line) === null ? [] : [line];
  return delim === null ? [] : splitRow(line, delim);
}

/**
 * @param {ArrayBuffer} buffer
 * @param {{filename?:string, encoding?:string, detectTypes?:boolean, textColumns?:import('./column-types.js').TextColumn[]}} [opts]
 *   `textColumns`: columns taken as text
 * @param {{ budget?: ImportBudget }} [context]
 * @returns {Promise<import('./index.js').ParseResult>}
 */
export async function parseAqdef(buffer, opts = {}, { budget } = {}) {
  // AQDEF is conventionally Windows-1252; allow override and handle UTF-8 BOM.
  const requested = opts.encoding || 'windows-1252';
  const head = new Uint8Array(buffer.slice(0, 3));
  const hasUtf8Bom = head[0] === 0xef && head[1] === 0xbb && head[2] === 0xbf;
  const encoding = hasUtf8Bom ? 'utf-8' : requested;
  const text = stripBom(decode(buffer, encoding));
  if (!text.trim()) {
    throw Object.assign(new Error('Empty AQDEF file'), { code: 'errAqdefEmpty' });
  }

  const lines = text.split(/\r?\n/);

  // Pass 1 — collect K-key metadata + verbose K0001/K0002 values.
  /** @type {Map<number, {name:string, code:string, values:Array}>} */
  const chars = new Map();
  let maxLen = 0;
  const ensureChar = (idx) => {
    if (!chars.has(idx)) {
      budget?.check('columns', chars.size + 1);
      budget?.check('cells', (chars.size + 1) * maxLen);
      chars.set(idx, { name: '', code: '', values: [] });
    }
    return chars.get(idx);
  };
  const addValue = (idx, raw) => {
    const { values } = ensureChar(idx);
    maxLen = Math.max(maxLen, values.length + 1);
    budget?.check('rows', maxLen);
    budget?.check('cells', maxLen * chars.size);
    checkFieldChars(budget, raw);
    values.push(parseNumber(raw) ?? raw);
  };
  let declaredCount = 0;
  let partDescription = '';
  let partCharge = '';
  /** Lines that don't match a K-key — candidates for the compact data section. */
  const dataLines = [];
  /** Line number in the file of each entry of `dataLines`. */
  const dataLineNumbers = [];
  /** Lines with measured values that find no place in the table. */
  const skippedLines = [];

  for (const [i, rawLine] of lines.entries()) {
    const line = rawLine.replace(/\r$/, '');
    if (!line.trim()) continue;
    if (!line.startsWith('K')) {
      dataLines.push(line);
      dataLineNumbers.push(i + 1);
      continue;
    }
    const m = KEY_RE.exec(line);
    if (!m) {
      dataLines.push(line);
      dataLineNumbers.push(i + 1);
      continue;
    }
    const key = m[1];
    const idx = m[2] ? parseInt(m[2], 10) : 0;
    const value = m[3].trim();
    checkFieldChars(budget, value);

    switch (key) {
      case '0100':
        declaredCount = parseInt(value, 10) || 0;
        break;
      case '1001':
        if (idx === 1 || idx === 0) partCharge = value;
        break;
      case '1002':
        if (idx === 1 || idx === 0) partDescription = value;
        break;
      case '2001':
        if (idx > 0) ensureChar(idx).code = value;
        break;
      case '2002':
        if (idx > 0) ensureChar(idx).name = value;
        break;
      case '0001':  // single variable value
      case '0002':  // attribute / count value
        if (idx > 0) addValue(idx, value);
        else skippedLines.push(i + 1);
        break;
      default:
        // K2101 nominal, K2110/2111 spec limits, K2142 unit etc. — informational
        // only for now; future enhancement could expose them as column metadata.
        if (key.startsWith('2') && idx > 0) {
          ensureChar(idx);  // touch so the characteristic exists
        }
        break;
    }
  }

  // Pass 2 — apply the compact data section (lines without K-keys).
  // Use the declared characteristic count (K0100) or the highest /n seen.
  const knownIndices = [...chars.keys()].sort((a, b) => a - b);
  const expected = declaredCount > 0
    ? declaredCount
    : (knownIndices.length || 0);

  if (expected > 0 && dataLines.length > 0) {
    const delim = pickDelimiter(dataLines, expected);
    if (delim !== null || expected === 1) {
      budget?.check('columns', expected);
      // Ensure all expected characteristics exist (data may use 1..expected).
      for (let i = 1; i <= expected; i++) ensureChar(i);
    }
    for (const [k, line] of dataLines.entries()) {
      const parts = rowFields(line, delim, expected);
      if (parts.length !== expected) {
        if (!METADATA_RE.test(line)) skippedLines.push(dataLineNumbers[k]);
        continue;
      }
      for (let i = 0; i < expected; i++) {
        addValue(i + 1, parts[i].trim() || null);
      }
    }
  }

  if (chars.size === 0) {
    throw Object.assign(new Error('No AQDEF characteristics found'), { code: 'errAqdefStructure' });
  }

  // Build columns in characteristic-index order.
  const sortedIdx = [...chars.keys()].sort((a, b) => a - b);
  addTableShape(budget, maxLen, sortedIdx.length);

  const columns = sortedIdx.map((idx, colPos) => {
    const c = chars.get(idx);
    const name = c.name || c.code || `Merkmal ${idx}`;
    const padded = c.values.length === maxLen
      ? c.values
      : c.values.concat(new Array(maxLen - c.values.length).fill(null));
    return { name, shortName: `C${colPos + 1}`, ...typeFileColumn(padded, { sheet: 0, column: colPos, name }, opts) };
  });

  if (maxLen === 0) {
    throw Object.assign(new Error('AQDEF has metadata but no values'), { code: 'errAqdefEmpty' });
  }

  const sheetName = partDescription || partCharge || basename(opts.filename);
  return {
    format: 'aqdef',
    sheets: [{
      name: sheetName,
      rowCount: maxLen,
      columns,
      ...skippedReport({ unit: 'line', at: skippedLines.sort((a, b) => a - b) }),
    }],
  };
}
