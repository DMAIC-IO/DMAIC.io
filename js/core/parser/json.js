/**
 * D.Mike — JSON / NDJSON Parser (core/parser/json.js)
 *
 * Supports the three JSON flavors that appear in practice for tabular data:
 *
 *   1. Records array (the format the worksheet itself emits):
 *        [{"name": "A", "value": 1}, {"name": "B", "value": 2}]
 *      → keys form column names (in insertion order of the first record).
 *
 *   2. Column-oriented object:
 *        {"name": ["A", "B"], "value": [1, 2]}
 *      → top-level keys are column names, values are arrays of equal length.
 *
 *   3. NDJSON / JSONL (one record per line; common for streaming logs):
 *        {"name": "A", "value": 1}
 *        {"name": "B", "value": 2}
 *      → each line is parsed as a record.
 *
 * Wrapper objects (`{"data": [...]}`, `{"rows": [...]}`, `{"records": [...]}`)
 * are unwrapped automatically when the wrapped value is a records array.
 *
 * Output: see `ParseResult` in index.js.
 */

import { ImportError } from '../import-errors.js';
import { typeFileColumn } from './column-types.js';
import { addTableShape, checkFieldChars } from './table-limits.js';
import { skippedReport } from './skipped.js';

/** @typedef {import('./table-limits.js').ImportBudget} ImportBudget */

const NDJSON_EXTS = new Set(['ndjson', 'jsonl']);
const SHORT_JSON_ESCAPES = new Set([8, 9, 10, 12, 13, 34, 92]);

function filenameStem(filename) {
  if (!filename) return 'Sheet 1';
  const noPath = filename.replace(/^.*[\\/]/, '');
  return noPath.replace(/\.[^.]+$/, '') || noPath;
}

function extOf(filename) {
  const m = /\.([^.]+)$/.exec(filename || '');
  return m ? m[1].toLowerCase() : '';
}

/** Read an ArrayBuffer as UTF-8 text and strip an optional BOM. */
function decodeUtf8(buffer) {
  const s = new TextDecoder('utf-8', { fatal: false }).decode(buffer);
  return s.charCodeAt(0) === 0xfeff ? s.slice(1) : s;
}

/** Number of UTF-16 code units in a quoted JSON string, including escapes. */
function quotedLength(text) {
  let length = 2;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (SHORT_JSON_ESCAPES.has(code)) {
      length += 2;
    } else if (code < 32 || (code >= 0xd800 && code <= 0xdfff)) {
      const next = text.charCodeAt(i + 1);
      if (code <= 0xdbff && code >= 0xd800 && next >= 0xdc00 && next <= 0xdfff) {
        length += 2;
        i++;
      } else {
        length += 6;
      }
    } else {
      length++;
    }
  }
  return length;
}

/** Measure JSON.stringify's output without building the serialized field. */
function serializedLength(root) {
  let length = 0;
  function* children(value) {
    const keys = Object.keys(value);
    length += 2 + Math.max(0, keys.length - 1);
    for (const key of keys) {
      if (!Array.isArray(value)) length += quotedLength(key) + 1;
      yield value[key];
    }
  }
  const stack = [[root][Symbol.iterator]()];
  while (stack.length > 0) {
    const next = stack.at(-1).next();
    if (next.done) {
      stack.pop();
      continue;
    }
    const value = next.value;
    if (typeof value === 'string') length += quotedLength(value);
    else if (value && typeof value === 'object') stack.push(children(value));
    else length += value === null || typeof value === 'number' && !Number.isFinite(value) ? 4 : String(value).length;
  }
  return length;
}

/** Convert a JSON cell before type detection. */
function prepareCell(value, budget) {
  if (value == null || value === '') return null;
  if (typeof value === 'number') return value;
  if (typeof value === 'object' && budget?.profile.fieldChars !== undefined) {
    budget.check('fieldChars', serializedLength(value));
  }
  const cell = typeof value === 'object' ? JSON.stringify(value) : String(value);
  checkFieldChars(budget, cell);
  return cell;
}

/** Check nested JSON fields before serializing them as cells. */
function checkJsonShape(root, budget) {
  if (!budget || (budget.profile.depth === undefined && budget.profile.fieldChars === undefined)) return;
  function* children(value) {
    if (Array.isArray(value)) {
      yield* value;
      return;
    }
    for (const key of Object.keys(value)) {
      checkFieldChars(budget, key);
      yield value[key];
    }
  }
  const stack = [[root][Symbol.iterator]()];
  while (stack.length > 0) {
    const next = stack.at(-1).next();
    if (next.done) {
      stack.pop();
      continue;
    }
    const value = next.value;
    budget.check('depth', stack.length);
    checkFieldChars(budget, value);
    if (value && typeof value === 'object') stack.push(children(value));
  }
}

/** @param {any} rec @returns {boolean} an object whose fields are cells */
const isRecord = (rec) => Boolean(rec) && typeof rec === 'object' && !Array.isArray(rec);

/** Records-array → column dictionary preserving first-record key order; `strays`: positions of entries without fields. */
function recordsToColumns(records, budget) {
  budget?.check('rows', records.length);
  const colOrder = [];
  const colSeen = new Set();
  for (const rec of records) {
    if (!isRecord(rec)) continue;
    for (const k of Object.keys(rec)) {
      if (colSeen.has(k)) continue;
      budget?.check('columns', colOrder.length + 1);
      checkFieldChars(budget, k);
      colSeen.add(k);
      colOrder.push(k);
    }
  }
  addTableShape(budget, records.length, colOrder.length);
  const columns = colOrder.map((name) => ({
    name,
    values: records.map((rec) => {
      if (!isRecord(rec)) return null;
      return Object.hasOwn(rec, name) ? prepareCell(rec[name], budget) : null;
    }),
  }));
  const strays = records.flatMap((rec, i) => (rec === null || isRecord(rec) ? [] : [i + 1]));
  return { columns, strays };
}

/** Column-oriented object {col: [v1,v2,...]} where every value is an array. */
function isColumnOrientedObject(obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return false;
  const keys = Object.keys(obj);
  if (keys.length === 0) return false;
  return keys.every((k) => Array.isArray(obj[k]));
}

function columnObjectToColumns(obj, budget) {
  const keys = Object.keys(obj);
  const maxLen = keys.reduce((m, k) => Math.max(m, obj[k].length), 0);
  addTableShape(budget, maxLen, keys.length);
  return keys.map((name) => {
    checkFieldChars(budget, name);
    const arr = obj[name];
    const values = new Array(maxLen);
    for (let i = 0; i < maxLen; i++) values[i] = prepareCell(arr[i], budget);
    return { name, values };
  });
}

/** Try to interpret a parsed JSON value as a tabular dataset → columns. */
function interpretJson(parsed, budget) {
  checkJsonShape(parsed, budget);
  if (Array.isArray(parsed)) {
    return recordsToColumns(parsed, budget);
  }
  if (parsed && typeof parsed === 'object') {
    for (const key of ['data', 'rows', 'records']) {
      if (Array.isArray(parsed[key])) return recordsToColumns(parsed[key], budget);
    }
    if (isColumnOrientedObject(parsed)) return { columns: columnObjectToColumns(parsed, budget), strays: [] };
  }
  return null;
}

/** Parse NDJSON: one record per non-empty line. */
function parseNdjson(text, budget) {
  const records = [];
  const lines = text.split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    let rec;
    try {
      rec = JSON.parse(trimmed);
    } catch (err) {
      throw Object.assign(new Error(`Invalid NDJSON line: ${  err.message}`), { code: 'errJsonParse' });
    }
    budget?.check('rows', records.length + 1);
    checkJsonShape(rec, budget);
    records.push(rec);
  }
  return records;
}

/** Final assembly: typed columns with shortName + rowCount. */
function finalize(rawColumns, opts) {
  return rawColumns.map((col, i) => {
    const name = col.name || `C${i + 1}`;
    return { name, shortName: `C${i + 1}`, ...typeFileColumn(col.values, { sheet: 0, column: i, name }, opts) };
  });
}

/**
 * @param {ArrayBuffer} buffer
 * @param {{filename?:string, detectTypes?:boolean, textColumns?:import('./column-types.js').TextColumn[]}} [opts] `textColumns`: columns taken as text
 * @param {{ budget?: ImportBudget }} [context]
 * @returns {Promise<import('./index.js').ParseResult>}
 */
export async function parseJson(buffer, opts = {}, { budget } = {}) {
  const text = decodeUtf8(buffer).trim();
  if (!text) {
    throw Object.assign(new Error('Empty JSON file'), { code: 'errJsonEmpty' });
  }

  const ext = extOf(opts.filename);
  const ndjsonByExt = NDJSON_EXTS.has(ext);

  /** @type {{ columns: Array<{ name: string, values: any[] }>, strays: number[] }|null} */
  let table;

  if (ndjsonByExt) {
    table = recordsToColumns(parseNdjson(text, budget), budget);
  } else {
    try {
      table = interpretJson(JSON.parse(text), budget);
    } catch (err) {
      if (!(err instanceof SyntaxError)) throw err;
      // Fall through to NDJSON heuristic — first non-blank line must parse.
      try {
        table = recordsToColumns(parseNdjson(text, budget), budget);
      } catch (err) {
        if (err instanceof ImportError) throw err;
        table = null;
      }
    }
  }

  if (!table || table.columns.length === 0) {
    throw Object.assign(new Error('No tabular data recognized'), { code: 'errJsonStructure' });
  }

  const finalized = finalize(table.columns, opts);
  const rowCount = finalized[0]?.values.length ?? 0;
  if (rowCount === 0) {
    throw Object.assign(new Error('No data rows'), { code: 'errJsonEmpty' });
  }

  return {
    format: 'json',
    sheets: [{
      name: filenameStem(opts.filename),
      rowCount,
      columns: finalized,
      ...skippedReport({ unit: 'record', at: table.strays }),
    }],
  };
}
