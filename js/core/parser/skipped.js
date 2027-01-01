/**
 * What a file holds and the table read from it does not: columns whose type
 * is unknown, rows that do not fit the table. The parsers put it on their
 * sheets, the import views name it before and after taking the data over.
 *
 * `skippedTexts` needs these texts of the caller: `skippedColumns`,
 * `skippedLines`, `skippedRecords` (each {n}, {list}) and `skippedMore`
 * ({list}, {n}).
 */

/** Positions a report lists; the others are only counted. */
const POSITIONS_KEPT = 20;

/** Names or positions in one sentence; the others are counted. */
const SHOWN = 5;

/**
 * @typedef {object} Skipped
 * @property {string[]} [columns] names of the columns left out
 * @property {{ unit: 'line'|'record', count: number, at: number[] }} [rows] rows left out: `at` are the first
 *   positions, from 1, as lines of the file or as records of a JSON list (whose row stays empty)
 */

/** @typedef {(key: string, params?: object) => string} Translate */

/**
 * The report of a parser, to be spread into its sheet.
 * @param {{ columns?: string[], unit?: 'line'|'record', at?: number[] }} found `at`: all positions of skipped rows
 * @returns {{ skipped?: Skipped }} empty if nothing was left out
 */
export function skippedReport({ columns = [], unit = 'line', at = [] }) {
  if (columns.length === 0 && at.length === 0) return {};
  return { skipped: {
    ...(columns.length > 0 ? { columns } : {}),
    ...(at.length > 0 ? { rows: { unit, count: at.length, at: at.slice(0, POSITIONS_KEPT) } } : {}),
  } };
}

/**
 * Number of columns and rows left out, without the numbers that are zero.
 * @param {ReadonlyArray<{ skipped?: Skipped }>} sheets
 * @returns {{ skippedColumns?: number, skippedRows?: number }}
 */
export function skippedTotals(sheets) {
  const columns = sheets.reduce((n, s) => n + (s.skipped?.columns?.length ?? 0), 0);
  const rows = sheets.reduce((n, s) => n + (s.skipped?.rows?.count ?? 0), 0);
  return { ...(columns > 0 ? { skippedColumns: columns } : {}), ...(rows > 0 ? { skippedRows: rows } : {}) };
}

/**
 * The report in words: one sentence for the columns, one for the rows.
 * @param {Skipped|undefined} skipped
 * @param {Translate} t
 * @returns {string[]} empty if nothing was left out
 */
export function skippedTexts(skipped, t) {
  /** @param {ReadonlyArray<string|number>} items @param {number} n number of all */
  const list = (items, n) => {
    const shown = items.slice(0, SHOWN);
    const text = shown.join(', ');
    return n > shown.length ? t('skippedMore', { list: text, n: n - shown.length }) : text;
  };
  const { columns, rows } = skipped ?? {};
  return [
    ...(columns ? [t('skippedColumns', { n: columns.length, list: list(columns, columns.length) })] : []),
    ...(rows ? [t(rows.unit === 'record' ? 'skippedRecords' : 'skippedLines', { n: rows.count, list: list(rows.at, rows.count) })] : []),
  ];
}

/**
 * A notice followed by what was left out.
 * @param {string} message @param {Skipped|undefined} skipped @param {Translate} t
 * @returns {string} the message itself if nothing was left out
 */
export function withSkipped(message, skipped, t) {
  const texts = skippedTexts(skipped, t);
  if (texts.length === 0) return message;
  return [/[.!?]$/.test(message) ? message : `${message}.`, ...texts].join(' ');
}
