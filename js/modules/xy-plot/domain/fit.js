/**
 * D.Mike — XY plot: fitted line per series, its equation and its table. Pure.
 */
import { linearFit } from '../../../engines/linear-fit.js';
import { formatNumber } from '../../../core/number-format.js';

/** Significant digits of the coefficients in the equation. */
const DIGITS = 5;

/** @typedef {import('../../../engines/linear-fit.js').LinearFit} LinearFit */

/**
 * The line in the form the chart draws, `null` without one.
 * @param {LinearFit} fit
 * @returns {{ slope: number, xMean: number, yMean: number, xMin: number, xMax: number }|null}
 */
export function chartLine({ problem, slope, xMean, yMean, xMin, xMax }) {
  return problem || slope === null ? null : { slope, xMean, yMean, xMin, xMax };
}

/**
 * Fits of the series that are drawn.
 * @param {{ name: string, x: number[], y: number[], visible?: boolean }[]} series
 * @returns {(LinearFit & { name: string })[]}
 */
export function fitSeries(series) {
  return series.filter((s) => s.visible !== false).map((s) => ({ name: s.name, ...linearFit(s.x, s.y) }));
}

/** @param {number} v @param {string} lang @returns {string} */
const coefficient = (v, lang) => formatNumber(Number(v.toPrecision(DIGITS)), lang);

/**
 * `y = a + b·x` in the app language.
 * @param {{ intercept: number, slope: number }} fit
 * @param {string} lang
 * @returns {string}
 */
export function equationText({ intercept, slope }, lang) {
  return `y = ${coefficient(intercept, lang).replace('-', '−')} ${slope < 0 ? '−' : '+'} ${coefficient(Math.abs(slope), lang)}·x`;
}

/**
 * Export of the table, raw numbers.
 * @param {readonly { name: string, n: number, intercept: number|null, slope: number|null, r2: number|null }[]} fits
 * @param {(key: string) => string} t
 * @returns {{ title: string, columns: { label: string, type: 'text'|'numeric' }[], rows: (string|number|null)[][] }}
 */
export function fitTable(fits, t) {
  return {
    title: t('fitTitle'),
    columns: [
      { label: t('fitColSeries'), type: 'text' },
      ...['fitColIntercept', 'fitColSlope'].map((k) => ({ label: t(k), type: /** @type {const} */ ('numeric') })),
      { label: 'R²', type: 'numeric' }, { label: 'n', type: 'numeric' },
    ],
    rows: fits.map((f) => [f.name, f.intercept, f.slope, f.r2, f.n]),
  };
}
