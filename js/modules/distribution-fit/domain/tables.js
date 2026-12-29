/**
 * D.Mike — Distribution fit: the result table (domain/tables.js)
 *
 * Table descriptor with raw values, for the table menu and for linked tables.
 * An update of a linked table matches columns by `key`: keys never change.
 */
import { finiteOrNull } from '../../../core/api/api-results.js';

/**
 * @typedef {import('../../../core/table-export/descriptor.js').TableDescriptor} TableDescriptor
 * @typedef {import('../../../core/table-link/linkable.js').TableContext} TableContext
 * @typedef {(key: string, params?: object) => string} T
 * @typedef {'good'|'moderate'|'poor'|'untestable'} Quality
 */

/** Text key per quality. @type {Readonly<Record<Quality, string>>} */
const QUALITY_KEYS = Object.freeze({ good: 'fitGood', moderate: 'fitModerate', poor: 'fitPoor', untestable: 'fitUntestable' });

/**
 * Quality of a p-value: good from 0.10, moderate from 0.05, else poor;
 * untestable without one.
 * @param {number|null} p @returns {Quality}
 */
export function quality(p) {
  if (p === null) return 'untestable';
  return p >= 0.1 ? 'good' : p >= 0.05 ? 'moderate' : 'poor';
}

/**
 * The ranking, best fit first: statistic and p-value raw, the parameters
 * unrounded in one text.
 * @param {readonly any[]|null|undefined} results fitted distributions
 * @param {T} t
 * @returns {TableDescriptor|null} `null` without a fitted distribution
 */
export function rankingTable(results, t) {
  if (!results?.length) return null;
  return {
    title: t('sectionRanking'),
    rowId: ['distribution', 'test'],
    columns: [
      { key: 'rank', label: t('colNum'), type: 'numeric' },
      { key: 'distribution', label: t('colDist'), type: 'text' },
      { key: 'params', label: t('colParams'), type: 'text' },
      { key: 'test', label: t('colTest'), type: 'text' },
      { key: 'statistic', label: t('colStat'), type: 'numeric' },
      { key: 'p', label: t('colP'), type: 'numeric' },
      { key: 'fit', label: t('colFit'), type: 'text' },
    ],
    rows: results.map((r, i) => {
      const isDisc = r.type === 'disc';
      return [
        i + 1,
        r.name,
        Object.entries(r.params ?? {}).map(([k, v]) => `${k}=${v}`).join('; '),
        t(isDisc ? 'symChi2' : 'symKs'),
        finiteOrNull(isDisc ? r.chi2?.chi2 : r.ks?.D),
        finiteOrNull(r.score),
        t(QUALITY_KEYS[quality(r.score)]),
      ];
    }),
  };
}

/** The linkable tables. */
export default {
  /** @param {TableContext} c */
  ranking: ({ d, t }) => rankingTable(d('result')?.results, t),
};
