/**
 * D.Mike — MSA type 1: the result tables (domain/tables.js)
 *
 * Table descriptors with raw values, for the table menu and for linked tables.
 * An update of a linked table matches columns by `key`: keys never change.
 */
import { finiteOrNull } from '../../../core/api/api-results.js';

/**
 * @typedef {import('../../../core/table-export/descriptor.js').TableDescriptor} TableDescriptor
 * @typedef {import('../../../core/table-link/linkable.js').TableContext} TableContext
 * @typedef {(key: string, params?: object) => string} T
 */

/**
 * The result of an analysis, `null` for missing or refused inputs.
 * @param {any} a value of the derived analysis
 * @returns {any}
 */
export const resultOf = (a) => (a && !a.invalid && a.error == null ? a : null);

/**
 * The statistics in one row, without units (the unit has its own column); the
 * resolution also in percent of the tolerance.
 * @param {any} r result, `null` without one
 * @param {string} unit
 * @param {T} t
 * @returns {TableDescriptor|null}
 */
export function statsTable(r, unit, t) {
  if (!r) return null;
  const hasResolution = r.resolution > 0;
  const cols = /** @type {[string, string, unknown][]} */ ([
    ['n', t('statN'), r.n],
    ['mean', t('statMean'), r.xbar],
    ['s', t('statStddev'), r.sg],
    ['min', t('statMin'), r.xmin],
    ['max', t('statMax'), r.xmax],
    ['range', t('statRange'), r.range],
    ['reference', t('statRef'), r.params.ref],
    ['tolerance', t('statTol'), r.T],
    ['resolution', t('statResolution'), hasResolution ? r.resolution : null],
    ['resolutionPct', t('statResolutionPct'), hasResolution ? r.resPercent : null],
    ['k1', 'k₁', r.params.k1],
    ['k2', 'k₂', r.params.k2],
  ]);
  return {
    title: t('statsTitle'),
    rowId: [],
    columns: [
      ...cols.map(([key, label]) => ({ key, label, type: /** @type {'numeric'} */ ('numeric') })),
      { key: 'unit', label: t('unit'), type: 'text' },
    ],
    rows: [[...cols.map(([, , value]) => finiteOrNull(value)), unit || null]],
  };
}

/** The linkable tables. */
export default {
  /** @param {TableContext} c */
  stats: ({ model, d, t }) => statsTable(resultOf(d('analysis')), model.params.unit, t),
};
