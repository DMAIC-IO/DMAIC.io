/**
 * D.Mike — Process capability: the result tables (domain/tables.js)
 *
 * Table descriptors with raw values, for the table menu and for linked tables.
 */
import { finiteOrNull } from '../../../core/agent/agent-results.js';

/**
 * @typedef {import('../../../core/table-export/descriptor.js').TableDescriptor} TableDescriptor
 * @typedef {import('../../../core/table-link/linkable.js').TableContext} TableContext
 * @typedef {(key: string, params?: object) => string} T
 */

/**
 * The statistics in one row; a limit, tolerance or target that is not set has no column.
 * @param {any} r result of the analysis, `null` without one
 * @param {T} t
 * @param {string} [withinLabel] name of σ within; by default without the figures it is based on,
 *   so that the column of a linked table keeps its name
 * @returns {TableDescriptor|null}
 */
export function statsTable(r, t, withinLabel = t('statStddevWithin')) {
  if (!r) return null;
  const cols = /** @type {[string, string, unknown][]} */ ([
    ['n', t('statN'), r.n],
    ['mean', t('statMean'), r.xbar],
    ['sigmaWithin', withinLabel, r.sigmaWithin],
    ['s', t('statStddevS'), r.s],
    ['min', t('statMin'), r.xmin],
    ['max', t('statMax'), r.xmax],
    r.hasLsl ? ['lsl', t('common.sym.lsl'), r.lsl] : null,
    r.hasUsl ? ['usl', t('common.sym.usl'), r.usl] : null,
    r.T != null ? ['tolerance', t('statTol'), r.T] : null,
    r.targetVal != null ? ['target', t('statTarget'), r.targetVal] : null,
  ].filter(Boolean));
  return {
    title: t('statsTitle'),
    columns: cols.map(([key, label]) => ({ key, label, type: 'numeric' })),
    rows: [cols.map(([, , value]) => finiteOrNull(value))],
  };
}

/**
 * Parts per million outside the limits; a missing limit is `null`.
 * @param {any} r result of the analysis, `null` without one
 * @param {T} t
 * @returns {TableDescriptor|null}
 */
export function ppmTable(r, t) {
  if (!r) return null;
  const row = (/** @type {string} */ key, /** @type {unknown[]} */ v) => [t(key), ...v.map(finiteOrNull)];
  return {
    title: t('ppmTitle'),
    columns: [
      { key: 'kind', label: t('ppmColKind'), type: 'text' },
      { key: 'below', label: '< LSL', type: 'numeric' },
      { key: 'above', label: '> USL', type: 'numeric' },
      { key: 'total', label: t('ppmColTotal'), type: 'numeric' },
    ],
    rows: [
      row('ppmRowObserved', [r.ppmObservedBelowLsl, r.ppmObservedAboveUsl, r.ppmObservedTotal]),
      row('ppmRowWithin', [r.ppmWithinBelowLsl, r.ppmWithinAboveUsl, r.ppmWithinTotal]),
      row('ppmRowOverall', [r.ppmBelowLsl, r.ppmAboveUsl, r.ppmTotal]),
    ],
  };
}

/** @param {TableContext} c @returns {any} */
const resultOf = ({ d }) => d('analysis')?.result ?? null;

/** The linkable tables. */
export default {
  /** @param {TableContext} c */
  stats: (c) => statsTable(resultOf(c), c.t),
  /** @param {TableContext} c */
  ppm: (c) => ppmTable(resultOf(c), c.t),
};
