/**
 * D.Mike — Process capability: the result tables (domain/tables.js)
 *
 * Table descriptors with raw values, for the table menu and for linked tables.
 */
import { finiteOrNull } from '../../../core/api/api-results.js';

/**
 * @typedef {import('../../../core/table-export/descriptor.js').TableDescriptor} TableDescriptor
 * @typedef {import('../../../core/table-link/linkable.js').TableContext} TableContext
 * @typedef {(key: string, params?: object) => string} T
 */

/** Parameter of a fitted distribution → column key. @type {Record<string, string>} */
const PARAM_COLUMN = { 'μ_log': 'muLog', 'σ_log': 'sigmaLog', k: 'k', 'λ': 'lambda', 'α': 'alpha', 'β': 'beta' };

/**
 * What an evaluation other than `normal` adds to the statistics: quantiles and
 * parameters of the distribution, or λ and the values on the Box-Cox scale.
 * @param {any} r result of the analysis
 * @param {T} t
 * @returns {[string, string, unknown][]} key, label, value
 */
export function evaluationCells(r, t) {
  if (r.quantiles) {
    return [
      ['quantileLow', t('statQuantileLow'), r.quantiles.low],
      ['quantileMedian', t('statQuantileMedian'), r.quantiles.median],
      ['quantileHigh', t('statQuantileHigh'), r.quantiles.high],
      ...Object.entries(r.fitParams).map(([name, v]) => /** @type {[string, string, unknown]} */ ([PARAM_COLUMN[name], name.replace('_', ' '), v])),
    ];
  }
  if (!r.transformed) return [];
  const { lambda, xbar, s, sigmaWithin, lsl, usl } = r.transformed;
  const on = (/** @type {string} */ name) => t('statTransformed', { name });
  return /** @type {[string, string, unknown][]} */ ([
    ['boxcoxLambda', t('statLambda'), lambda],
    ['meanTransformed', on('x̄'), xbar],
    ['sigmaWithinTransformed', on(t('sigmaWithinSym')), sigmaWithin],
    ['sTransformed', on('s'), s],
    lsl === null ? null : ['lslTransformed', on(t('common.sym.lsl')), lsl],
    usl === null ? null : ['uslTransformed', on(t('common.sym.usl')), usl],
  ].filter(Boolean));
}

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
    r.sigmaWithin === null ? null : ['sigmaWithin', withinLabel, r.sigmaWithin],
    ['s', t('statStddevS'), r.s],
    ['min', t('statMin'), r.xmin],
    ['max', t('statMax'), r.xmax],
    r.hasLsl ? ['lsl', t('common.sym.lsl'), r.lsl] : null,
    r.hasUsl ? ['usl', t('common.sym.usl'), r.usl] : null,
    r.T != null ? ['tolerance', t('statTol'), r.T] : null,
    r.targetVal != null ? ['target', t('statTarget'), r.targetVal] : null,
    ...evaluationCells(r, t),
  ].filter(Boolean));
  return {
    title: t('statsTitle'),
    rowId: [],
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
      ...(r.ppmWithinTotal === null ? [] : [row('ppmRowWithin', [r.ppmWithinBelowLsl, r.ppmWithinAboveUsl, r.ppmWithinTotal])]),
      row('ppmRowOverall', [r.ppmBelowLsl, r.ppmAboveUsl, r.ppmTotal]),
    ],
  };
}

/** The indices, by the names of the result. */
const INDICES = Object.freeze(['Cp', 'Cpk', 'Pp', 'Ppk']);

/**
 * The capability indices with their confidence bounds, as the cards show them.
 * Always four rows: an index that does not exist is empty.
 * @param {any} r result of the analysis, `null` without one
 * @param {T} t
 * @returns {TableDescriptor|null}
 */
export function indicesTable(r, t) {
  if (!r) return null;
  return {
    title: t('indicesTitle'),
    columns: [
      { key: 'index', label: t('indicesColIndex'), type: 'text' },
      { key: 'value', label: t('indicesColValue'), type: 'numeric' },
      { key: 'lower', label: t('common.tableExport.ciLow'), type: 'numeric' },
      { key: 'upper', label: t('common.tableExport.ciHigh'), type: 'numeric' },
    ],
    rows: INDICES.map((name) => [name, r[name], r[`${name}CI`]?.[0], r[`${name}CI`]?.[1]]
      .map((v, i) => (i === 0 ? v : finiteOrNull(v)))),
  };
}

/** @param {TableContext} c @returns {any} */
const resultOf = ({ d }) => d('analysis')?.result ?? null;

/** The linkable tables. */
export default {
  /** @param {TableContext} c */
  indices: (c) => indicesTable(resultOf(c), c.t),
  /** @param {TableContext} c */
  stats: (c) => statsTable(resultOf(c), c.t),
  /** @param {TableContext} c */
  ppm: (c) => ppmTable(resultOf(c), c.t),
};
