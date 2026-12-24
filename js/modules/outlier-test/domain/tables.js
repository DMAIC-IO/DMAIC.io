/**
 * D.Mike — Outlier test: the result tables (domain/tables.js)
 *
 * Table descriptors with raw values, for the table menu and for linked tables.
 * An update of a linked table matches columns by `key`: keys never change.
 */
import { finiteOrNull } from '../../../core/api/api-results.js';
import { sourceColumns } from '../../../core/source-columns.js';
import { ALL_METHODS, analyze, flagsByIndex, inputValues } from './analyze.js';
import { methodLabel, shortLabel } from './labels.js';

/**
 * @typedef {import('../../../core/table-export/descriptor.js').TableDescriptor} TableDescriptor
 * @typedef {import('../../../core/table-link/linkable.js').TableContext} TableContext
 * @typedef {import('./analyze.js').Analysis} Analysis
 * @typedef {(key: string, params?: object) => string} T
 */

/**
 * The flagged points: number (from 1), value, one yes/no column per method
 * that ran, and the count.
 * @param {number[]} values
 * @param {Analysis|null} analysis
 * @param {T} t
 * @returns {TableDescriptor|null} `null` when no point is flagged
 */
export function flaggedTable(values, analysis, t) {
  const flags = analysis ? flagsByIndex(analysis) : new Map();
  if (!analysis || flags.size === 0) return null;
  const methods = ALL_METHODS.filter((id) => analysis.results[id]);
  return {
    title: t('sectionFlagged'),
    columns: [
      { key: 'point', label: '#', type: 'numeric' },
      { key: 'value', label: t('value'), type: 'numeric' },
      ...methods.map((id) => ({ key: id, label: shortLabel(id), type: /** @type {const} */ ('text') })),
      { key: 'count', label: 'Σ', type: 'numeric' },
    ],
    rows: [...flags.keys()].sort((a, b) => a - b).map((idx) => {
      const set = flags.get(idx);
      return [idx + 1, finiteOrNull(values[idx]), ...methods.map((id) => set.has(id)), set.size];
    }),
  };
}

/**
 * The steps of the generalized ESD test; a step rejects when R > λ.
 * @param {Analysis|null} analysis
 * @param {T} t
 * @returns {TableDescriptor|null} `null` when the test did not run or has no steps
 */
export function esdStepsTable(analysis, t) {
  const steps = analysis?.results['generalized-esd']?.steps;
  if (!Array.isArray(steps) || steps.length === 0) return null;
  return {
    title: methodLabel('generalized-esd', t),
    columns: [
      { key: 'step', label: t('symStep'), type: 'numeric' },
      { key: 'value', label: t('value'), type: 'numeric' },
      { key: 'r', label: t('symR'), type: 'numeric' },
      { key: 'lambda', label: t('symLambda'), type: 'numeric' },
      { key: 'reject', label: t('stepsReject'), type: 'text' },
    ],
    rows: steps.map((s) => [finiteOrNull(s.i), finiteOrNull(s.value), finiteOrNull(s.R), finiteOrNull(s.lambda), s.R > s.lambda]),
  };
}

/** @param {TableContext} c @returns {{ values: number[], analysis: Analysis|null }} */
function resultOf({ model, src }) {
  const values = inputValues(model, sourceColumns(src));
  return { values, analysis: analyze(values, model) };
}

/** The linkable tables. */
export default {
  /** @param {TableContext} c */
  flagged(c) {
    const { values, analysis } = resultOf(c);
    return flaggedTable(values, analysis, c.t);
  },
  /** @param {TableContext} c */
  esdSteps: (c) => esdStepsTable(resultOf(c).analysis, c.t),
};
