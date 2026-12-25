/**
 * D.Mike — Data transformation: the result tables (domain/tables.js)
 *
 * Table descriptors with raw values, for the table menu and for linked tables.
 * An update of a linked table matches columns by `key`: keys never change. The
 * module calculates in a task of the viewmodel; a link calls the same functions
 * with the same cells.
 */
import { sourceCells } from './model.js';
import { analyze } from './analyze.js';
import { analyzeShift } from './shift.js';
import { transformOf } from './transforms.js';

/**
 * @typedef {import('./analyze.js').Result} Result
 * @typedef {import('./analyze.js').Descriptives} Descriptives
 * @typedef {import('../../../core/table-export/descriptor.js').TableDescriptor} TableDescriptor
 * @typedef {import('../../../core/table-export/descriptor.js').TableColumn} TableColumn
 * @typedef {import('../../../core/table-link/linkable.js').TableContext} TableContext
 * @typedef {{ original: ReadonlyArray<number|null>, transformed: ReadonlyArray<number|null> }} Series
 * @typedef {(key: string, params?: object) => string} T
 */

/** The statistics in display order: text key and name in `Descriptives`; n stands before them. */
export const STATS = Object.freeze(/** @type {Array<[string, 'mean'|'std'|'median'|'skewness'|'kurtosis'|'min'|'max']>} */ ([
  ['statMean', 'mean'], ['statStd', 'std'], ['statMedian', 'median'], ['statSkewness', 'skewness'],
  ['statKurtosis', 'kurtosis'], ['common.sym.min', 'min'], ['common.sym.max', 'max'],
]));

/** @param {string} key @param {string} label @returns {TableColumn} */
const numeric = (key, label) => ({ key, label, type: 'numeric' });

/**
 * The statistics as on screen: a row per statistic, a column per series.
 * @param {Result|null} result @param {T} t
 * @returns {TableDescriptor|null} `null` without a result
 */
export function statsExport(result, t) {
  if (!result) return null;
  return {
    title: t('descriptiveStats'),
    columns: [{ key: 'statistic', label: t('statistic'), type: 'text' }, numeric('original', t('original')), numeric('transformed', t('transformed'))],
    rows: [
      [t('common.sym.n'), result.n, result.n],
      ...STATS.map(([label, k]) => [t(label), result.original[k], result.transformed[k]]),
    ],
  };
}

/**
 * The linkable form: a row per series, a column per statistic. The
 * transformation has a column, since nothing else names it in a worksheet.
 * @param {Result|null} result @param {T} t
 * @returns {TableDescriptor|null} `null` without a result
 */
export function statsTable(result, t) {
  if (!result) return null;
  /** @param {string} name @param {string|null} transformation @param {Descriptives} d @returns {(string|number|null)[]} */
  const row = (name, transformation, d) => [name, transformation, result.n, ...STATS.map(([, k]) => d[k])];
  return {
    title: t('descriptiveStats'),
    rowId: ['series'],
    columns: [
      { key: 'series', label: t('common.statsPanel.series'), type: 'text' },
      { key: 'transformation', label: t('transformation'), type: 'text' },
      numeric('n', t('common.sym.n')), ...STATS.map(([label, k]) => numeric(k, t(label))),
    ],
    rows: [
      row(t('original'), null, result.original),
      row(t('transformed'), t(transformOf(result.transform)?.nameKey ?? ''), result.transformed),
    ],
  };
}

/**
 * A shifted column with all its rows, not only the preview.
 * @param {Series|null} series @param {T} t
 * @returns {TableDescriptor|null} `null` without values
 */
export function shiftTable(series, t) {
  if (!series) return null;
  return {
    title: t('shifted'),
    columns: [numeric('row', t('shiftRow')), numeric('original', t('original')), numeric('shifted', t('shifted'))],
    rows: series.original.map((v, i) => [i + 1, v, series.transformed[i]]),
  };
}

/**
 * A calculation whose data may not fit: the module shows the reason, a link has no result.
 * @template R @param {() => R} run @returns {R|null}
 */
function resultOf(run) {
  try { return run(); } catch { return null; }
}

/** The linkable tables. */
export default {
  /** @param {TableContext} c */
  stats: ({ model, src, t }) => {
    if (model.currentTF === 'shift') return null;
    return statsTable(resultOf(() => analyze(sourceCells(src, model.columnRef), model))?.result ?? null, t);
  },
  /** @param {TableContext} c */
  shifted: ({ model, src, t }) => {
    if (model.currentTF !== 'shift') return null;
    const original = sourceCells(src, model.columnRef);
    const out = resultOf(() => analyzeShift(original, model.shiftRows));
    return shiftTable(out && { original, transformed: out.transformed }, t);
  },
};
