/**
 * What a file holds and the table read from it does not: columns whose type
 * is unknown, rows that do not fit the table, cells that hold an error. The parsers put it on their
 * sheets, the import views name it before and after taking the data over.
 *
 * `skippedTexts` needs these texts of the caller: `skippedColumns`,
 * `skippedLines`, `skippedRecords`, `skippedCells` (each {n}, {list}) and `skippedMore`
 * ({list}, {n}).
 */

/** Positions and cells a report lists; the others are only counted. */
const POSITIONS_KEPT = 20;

/** Names or positions in one sentence; the others are counted. */
const SHOWN = 5;

/** @typedef {{ at: string, text: string }} ErrorCell address in the file (`B2`) and the error it shows (`#N/A`) */

/**
 * @typedef {object} Skipped
 * @property {string[]} [columns] names of the columns left out
 * @property {{ unit: 'line'|'record', count: number, at: number[] }} [rows] rows left out: `at` are the first
 *   positions, from 1, as lines of the file or as records of a JSON list (whose row stays empty)
 * @property {{ count: number, at: ErrorCell[] }} [cells] cells with an error, empty in the table: `at` are the first ones
 */

/** @typedef {(key: string, params?: object) => string} Translate */

/**
 * The report of a parser, to be spread into its sheet.
 * @param {{ columns?: string[], unit?: 'line'|'record', at?: number[], cells?: ErrorCell[] }} found
 *   `at`: all positions of skipped rows; `cells`: all cells with an error
 * @returns {{ skipped?: Skipped }} empty if nothing was left out
 */
export function skippedReport({ columns = [], unit = 'line', at = [], cells = [] }) {
  if (columns.length === 0 && at.length === 0 && cells.length === 0) return {};
  return { skipped: {
    ...(columns.length > 0 ? { columns } : {}),
    ...(at.length > 0 ? { rows: { unit, count: at.length, at: at.slice(0, POSITIONS_KEPT) } } : {}),
    ...(cells.length > 0 ? { cells: { count: cells.length, at: cells.slice(0, POSITIONS_KEPT) } } : {}),
  } };
}

/**
 * Number of columns, rows and cells left out, without the numbers that are zero.
 * @param {ReadonlyArray<{ skipped?: Skipped }>} sheets
 * @returns {{ skippedColumns?: number, skippedRows?: number, skippedCells?: number }}
 */
export function skippedTotals(sheets) {
  const columns = sheets.reduce((n, s) => n + (s.skipped?.columns?.length ?? 0), 0);
  const rows = sheets.reduce((n, s) => n + (s.skipped?.rows?.count ?? 0), 0);
  const cells = sheets.reduce((n, s) => n + (s.skipped?.cells?.count ?? 0), 0);
  return {
    ...(columns > 0 ? { skippedColumns: columns } : {}),
    ...(rows > 0 ? { skippedRows: rows } : {}),
    ...(cells > 0 ? { skippedCells: cells } : {}),
  };
}

/**
 * The report in words: one sentence each for the columns, the rows and the cells.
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
  const { columns, rows, cells } = skipped ?? {};
  return [
    ...(columns ? [t('skippedColumns', { n: columns.length, list: list(columns, columns.length) })] : []),
    ...(rows ? [t(rows.unit === 'record' ? 'skippedRecords' : 'skippedLines', { n: rows.count, list: list(rows.at, rows.count) })] : []),
    ...(cells ? [t('skippedCells', { n: cells.count, list: list(cells.at.map((c) => `${c.at} (${c.text})`), cells.count) })] : []),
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
