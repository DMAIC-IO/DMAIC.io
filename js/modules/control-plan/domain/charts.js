/**
 * D.Mike — Control plan: the charts a row can link.
 *
 * What the plan reads of a chart is its `signalLog`; whether the chart has a
 * result tells `result`. The transformed I-MR chart computes its result in a
 * task that runs only while it is open, so its log says it instead (`null`
 * without a result). Pure.
 */
import { pickSignalLog } from './rows.js';

/** @typedef {import('./rows.js').SignalLogEntry} SignalLogEntry */

/** Per linkable chart module: the text key of its type and the fields the plan reads. */
const CHARTS = Object.freeze({
  'control-chart': { label: 'chartVariables', fields: ['result', 'signalLog'] },
  'attribute-control-chart': { label: 'chartAttribute', fields: ['result', 'signalLog'] },
  'rare-event-chart': { label: 'chartRareEvent', fields: ['result', 'signalLog'] },
  'short-run-chart': { label: 'chartShortRun', fields: ['result', 'signalLog'] },
  'time-weighted-chart': { label: 'chartTimeWeighted', fields: ['result', 'signalLog'] },
  'multivariate-control-chart': { label: 'chartMultivariate', fields: ['result', 'signalLog'] },
  'transformed-imr-chart': { label: 'chartTransformed', fields: ['signalLog'] },
});

/** @typedef {keyof typeof CHARTS} ChartModule */

/** The chart modules a row can link. */
export const CHART_MODULES = Object.freeze(/** @type {ChartModule[]} */ (Object.keys(CHARTS)));

/**
 * Type guard: is `id` one of the chart modules the plan can read and write to?
 * @param {string} id @returns {id is ChartModule}
 */
export const isChartModule = (id) => Object.hasOwn(CHARTS, id);

/**
 * The text key that names the type of a chart.
 * @param {string} moduleId @returns {string}
 */
export const chartTypeKey = (moduleId) => (isChartModule(moduleId) ? CHARTS[moduleId].label : 'chartTitle');

/**
 * The fields to read of a chart.
 * @param {string} moduleId @returns {string[]}
 */
export const signalFields = (moduleId) => (isChartModule(moduleId) ? [...CHARTS[moduleId].fields] : []);

/**
 * The signals of a chart as read with `signalFields`.
 * @param {string} moduleId
 * @param {any} read
 * @returns {SignalLogEntry[]|null} `null` while the chart has no result
 */
export function signalsOfRead(moduleId, read) {
  if (!read || !Array.isArray(read.signalLog)) return null;
  if (signalFields(moduleId).includes('result') && (read.result === null || read.result === undefined)) return null;
  return pickSignalLog(read.signalLog);
}
