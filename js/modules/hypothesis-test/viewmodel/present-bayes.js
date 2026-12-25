/**
 * D.Mike — Hypothesis test: display of the Bayes view
 * (viewmodel/present-bayes.js). Pure: translator and language come in.
 */
import { formatNumber } from '../../../core/number-format.js';
import { densityCurve, normalPdf } from '../../../engines/bayes-conjugate-engine.js';

/** @typedef {import('../domain/bayes.js').BayesResult} BayesResult */
/** @typedef {(key: string, params?: Record<string, unknown>) => string} T */

/** Parameter and reference of a layout as symbols. */
const SYMBOLS = Object.freeze({
  one: { name: 'μ', greater: 'P(μ > μ₀)', less: 'P(μ < μ₀)' },
  two: { name: 'μ₁ − μ₂', greater: 'P(μ₁ > μ₂)', less: 'P(μ₁ < μ₂)' },
  paired: { name: 'μ_d', greater: 'P(μ_d > μ_d₀)', less: 'P(μ_d < μ_d₀)' },
});

/** Text key per prior. */
const PRIOR_KEYS = Object.freeze({ sceptical: 'bayesPriorSceptical', weak: 'bayesPriorWeak', wide: 'bayesPriorWide' });

/** From this widening on the note on the spread is a warning. */
const WIDENING_LIMIT = 0.05;

/**
 * @typedef {object} BayesDisplay
 * @property {{ key: string, label: string, help: string, value: string }[]} metrics
 * @property {string} greaterLabel
 * @property {{ prior: string, priorSd: string, mean: string, interval: string, pGreater: string, chosen: string }[]} rows
 * @property {string} agreement
 * @property {string} agreementClass
 * @property {string} spreadNote
 * @property {string} spreadClass
 */

/**
 * A probability with four decimals; never a plain 0 or 1.
 * @param {number} p @param {string} lang @returns {string}
 */
function probability(p, lang) {
  const f = (/** @type {number} */ v) => formatNumber(v, lang, { decimals: 4 });
  if (p < 0.0001) return `< ${f(0.0001)}`;
  return p > 0.9999 ? `> ${f(0.9999)}` : f(p);
}

/**
 * The name of a prior in the language of the app.
 * @param {'sceptical'|'weak'|'wide'} prior @param {T} t @returns {string}
 */
export const priorName = (prior, t) => t(PRIOR_KEYS[prior]);

/**
 * The Bayes view as texts; null while there is nothing to show.
 * @param {BayesResult|undefined} b @param {{ testType: string, bayesSigma: number|null }} model @param {T} t @param {string} lang
 * @returns {BayesDisplay|null}
 */
export function presentBayes(b, model, t, lang) {
  if (b?.status !== 'ok') return null;
  const s = SYMBOLS[/** @type {keyof typeof SYMBOLS} */ (model.testType)];
  const num = (/** @type {number|null} */ v) => formatNumber(/** @type {number} */ (v), lang, { decimals: 4 });
  const interval = (/** @type {{ lower: number|null, upper: number|null }} */ r) => `[${num(r.lower)}; ${num(r.upper)}]`;
  const level = formatNumber(Math.round(/** @type {number} */ (b.level) * 1000) / 10, lang);
  const metric = (/** @type {string} */ key, /** @type {string} */ label, /** @type {string} */ value) => (
    { key, label, value, help: `modules.hypothesis-test.types.BayesResult.${key}` });
  const widening = b.tWidening;
  return {
    metrics: [
      metric('mean', t('bayesMean', { parameter: s.name }), num(b.mean)),
      metric('lower', t('bayesInterval', { level }), interval(b)),
      metric('pGreater', s.greater, probability(/** @type {number} */ (b.pGreater), lang)),
      metric('pLess', s.less, probability(/** @type {number} */ (b.pLess), lang)),
    ],
    greaterLabel: s.greater,
    rows: b.sensitivity.map((r) => ({
      prior: priorName(r.prior, t), priorSd: num(r.priorSd), mean: num(r.mean), interval: interval(r),
      pGreater: probability(r.pGreater, lang), chosen: r.prior === b.prior ? 'hyptest__bayes-chosen' : '',
    })),
    agreement: t(b.priorsAgree ? 'bayesPriorsAgree' : 'bayesPriorsDiffer'),
    agreementClass: b.priorsAgree ? 'hyptest__decision--accept' : 'hyptest__decision--warn',
    spreadNote: widening === null
      ? t('bayesSpreadGiven', { sigma: formatNumber(/** @type {number} */ (model.bayesSigma), lang) })
      : t('bayesSpreadPlugIn', { percent: formatNumber(widening * 100, lang, { decimals: 1 }) }),
    spreadClass: widening !== null && widening >= WIDENING_LIMIT ? 'hyptest__decision--warn' : 'hyptest__bayes-note',
  };
}

/**
 * Prior and posterior density with the credible interval and the reference;
 * null while there is nothing to show.
 * @param {BayesResult|undefined} b @param {{ testType: string }} model @param {T} t
 * @returns {object|null} config of the scatter-chart widget
 */
export function bayesChart(b, model, t) {
  if (b?.status !== 'ok') return null;
  const { mean, sd, lower, upper, reference, priorSd } = /** @type {Record<string, number>} */ (/** @type {unknown} */ (b));
  const lo = Math.min(mean - 4.5 * sd, reference - sd);
  const hi = Math.max(mean + 4.5 * sd, reference + sd);
  const line = (/** @type {string} */ key, /** @type {string} */ name, /** @type {number} */ m, /** @type {number} */ s, /** @type {object} */ look) => ({
    key, name, color: 'transparent', stroke: 'transparent', markerSize: 0,
    ...densityCurve((x) => normalPdf(x, m, s), lo, hi), connectLine: { show: true, width: 2, ...look },
  });
  return {
    title: t('bayesChartTitle'), xLabel: SYMBOLS[/** @type {keyof typeof SYMBOLS} */ (model.testType)].name, yLabel: t('bayesDensity'),
    showLegend: true, yMin: 0,
    moduleRefLines: [{ key: 'l:reference', dir: 'v', value: reference, dash: 'dash', width: 1, color: 'var(--color-error)', label: t(model.testType === 'two' ? 'bayesNoDifference' : 'bayesReference') }],
    moduleRefAreas: [{ key: 'a:interval', dir: 'x', min: lower, max: upper, color: 'rgba(44,95,138,0.12)', label: t('bayesIntervalShort') }],
    series: [
      line('prior', t('bayesPriorCurve'), reference, priorSd, { dash: 'dash', color: 'var(--color-chart-2)' }),
      line('posterior', t('bayesPosteriorCurve'), mean, sd, { dash: 'solid', color: 'var(--color-chart-1)' }),
    ],
  };
}
