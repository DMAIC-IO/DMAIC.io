/**
 * D.Mike — Stats table as a table descriptor (table-export/stats-descriptor.js)
 *
 * Turns the rows of the stats-table widget (computeSeriesStats) into a
 * TableDescriptor: one row per statistic, one column per series, plus a
 * lower and an upper CI column for series that carry intervals. Values are
 * raw numbers; screen rounding is not applied.
 *
 * `seriesStatsTable` is the linkable form with one row per series. A linked
 * column keeps its heading, so a column per series would go on naming a column
 * that was replaced; its columns are the statistics, which never change.
 */
import { DEFAULT_COLUMNS } from '../stats-panel.js';

/** @param {unknown} v @returns {number|null} */
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** @param {any} s @returns {boolean} whether any CI of the series has finite bounds */
const hasCi = (s) => DEFAULT_COLUMNS.some((c) => c.ci && Array.isArray(s.ci?.[c.key])
  && num(s.ci[c.key][0]) !== null && num(s.ci[c.key][1]) !== null);

/**
 * Build the descriptor of the descriptive statistics table.
 *
 * @param {Array<{ name: string, stats: ?Object<string, number>, ci?: Object<string, ?number[]> }>|null|undefined} rows
 * @param {{ t: (key: string, params?: object) => string, confLevel?: number }} opts
 * @returns {import('./descriptor.js').TableDescriptor|null} null when there are no rows
 */
export function statsTableDescriptor(rows, { t }) {
  if (!Array.isArray(rows) || rows.length === 0) return null;
  const ciLow = t('common.tableExport.ciLow');
  const ciHigh = t('common.tableExport.ciHigh');

  /** @type {import('./descriptor.js').TableColumn[]} */
  const columns = [{ label: t('common.tableExport.statsMetric'), type: 'text' }];
  /** @type {Array<(col: any) => number|null>} */
  const cells = [];
  for (const s of rows) {
    columns.push({ label: s.name, type: 'numeric' });
    cells.push((col) => num(s.stats?.[col.key]));
    if (hasCi(s)) {
      columns.push({ label: `${s.name} – ${ciLow}`, type: 'numeric' });
      columns.push({ label: `${s.name} – ${ciHigh}`, type: 'numeric' });
      cells.push((col) => (col.ci ? num(s.ci?.[col.key]?.[0]) : null));
      cells.push((col) => (col.ci ? num(s.ci?.[col.key]?.[1]) : null));
    }
  }

  const body = DEFAULT_COLUMNS.map((col) => [t(`common.statsPanel.${col.i18nKey}`), ...cells.map((cell) => cell(col))]);
  return { title: t('common.tableExport.statsTitle'), columns, rows: body };
}

/**
 * The linkable statistics table: a row per series, a column per statistic and
 * per confidence bound. Every column always exists.
 *
 * @param {ReadonlyArray<{ name: string, stats: any, ci?: any }>|null|undefined} rows derived `stats` of a chart module
 * @param {(key: string, params?: object) => string} t
 * @returns {import('./descriptor.js').TableDescriptor|null} null without a series
 */
export function seriesStatsTable(rows, t) {
  if (!Array.isArray(rows) || rows.length === 0) return null;
  /** @type {{ key: string, label: string, value: (s: any) => number|null }[]} */
  const cols = DEFAULT_COLUMNS.flatMap(({ key, i18nKey, ci }) => {
    const label = t(`common.statsPanel.${i18nKey}`);
    const bound = (/** @type {string} */ suffix, /** @type {string} */ text, /** @type {number} */ i) => (
      { key: `${key}${suffix}`, label: `${label} – ${t(text)}`, value: (/** @type {any} */ s) => num(s.ci?.[key]?.[i]) });
    return [
      { key, label, value: (/** @type {any} */ s) => num(s.stats?.[key]) },
      ...(ci ? [bound('Low', 'common.tableExport.ciLow', 0), bound('High', 'common.tableExport.ciHigh', 1)] : []),
    ];
  });
  return {
    title: t('common.tableExport.statsTitle'),
    columns: [
      { key: 'series', label: t('common.statsPanel.series'), type: 'text' },
      ...cols.map(({ key, label }) => ({ key, label, type: /** @type {const} */ ('numeric') })),
    ],
    rows: rows.map((s) => [s.name, ...cols.map((c) => c.value(s))]),
  };
}
