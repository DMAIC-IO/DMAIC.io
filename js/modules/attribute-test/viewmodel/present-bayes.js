/**
 * D.Mike — Attribute test: display of the Bayes view
 * (viewmodel/present-bayes.js). Pure: translator and language come in.
 */
import { formatNumber } from '../../../core/number-format.js';
import { formatValue } from '../domain/format.js';
import { PRIOR_KEYS } from '../domain/tables.js';
import { isRate } from '../domain/bayes.js';
import { betaPdf, gammaPdf, densityCurve } from '../../../engines/bayes-conjugate-engine.js';

/** @typedef {import('../domain/bayes.js').BayesResult} BayesResult */
/** @typedef {(key: string, params?: Record<string, unknown>) => string} T */

/** Parameter and probabilities per test type as symbols. */
const SYMBOLS = Object.freeze({
  one: { name: 'p', greater: 'P(p > p₀)', less: 'P(p < p₀)' },
  two: { name: 'p₁ − p₂', greater: 'P(p₁ > p₂)', less: 'P(p₁ < p₂)' },
  rate1: { name: 'λ', greater: 'P(λ > λ₀)', less: 'P(λ < λ₀)' },
  rate2: { name: 'λ₁ − λ₂', greater: 'P(λ₁ > λ₂)', less: 'P(λ₁ < λ₂)' },
});

/** Two rates against a hypothesized difference other than 0. */
const RATE_DIFFERENCE = Object.freeze({ name: 'λ₁ − λ₂', greater: 'P(λ₁ − λ₂ > Δ₀)', less: 'P(λ₁ − λ₂ < Δ₀)' });

/** Curve colours, first and second sample. */
const COLORS = Object.freeze(['var(--color-chart-1)', 'var(--color-chart-2)']);

/**
 * @typedef {object} BayesDisplay
 * @property {{ key: string, label: string, help: string, value: string }[]} stats
 * @property {string} greaterLabel
 * @property {{ prior: string, shapes: string, mean: string, interval: string, pGreater: string, chosen: string }[]} rows
 * @property {string} assumption
 * @property {string} agreement
 * @property {string} agreementClass
 */

/**
 * A probability with four decimals; never a plain 0 or 1.
 * @param {number} p @param {string} lang @returns {string}
 */
function probability(p, lang) {
  return p > 0.9999 ? `> ${formatNumber(0.9999, lang, { decimals: 4 })}` : formatValue({ t: 'p', v: p }, lang, 'display');
}

/**
 * The Bayes view as texts; null while there is nothing to show.
 * @param {BayesResult|undefined} b @param {{ testKind: string }} model @param {T} t @param {string} lang
 * @returns {BayesDisplay|null}
 */
export function presentBayes(b, model, t, lang) {
  if (b?.status !== 'ok') return null;
  const rate = isRate(model.testKind);
  const s = model.testKind === 'rate2' && b.reference !== 0 ? RATE_DIFFERENCE : SYMBOLS[/** @type {keyof typeof SYMBOLS} */ (model.testKind)];
  // Four significant digits also for rare events.
  const num = (/** @type {number|null} */ v) => formatValue({ t: 'rate', v }, lang, 'display');
  const interval = (/** @type {{ lower: number|null, upper: number|null }} */ r) => `[${num(r.lower)}; ${num(r.upper)}]`;
  const short = (/** @type {number} */ v) => formatNumber(Number(v.toPrecision(4)), lang);
  const level = formatNumber(Math.round(/** @type {number} */ (b.level) * 1000) / 10, lang);
  const stat = (/** @type {string} */ key, /** @type {string} */ label, /** @type {string} */ value) => (
    { key, label, value, help: `modules.attribute-test.types.BayesResult.${key}` });
  return {
    stats: [
      stat('mean', t('bayesMean', { parameter: s.name }), num(b.mean)),
      stat('lower', t('bayesInterval', { level }), interval(b)),
      stat('pGreater', s.greater, probability(/** @type {number} */ (b.pGreater), lang)),
      stat('pLess', s.less, probability(/** @type {number} */ (b.pLess), lang)),
    ],
    greaterLabel: s.greater,
    rows: b.sensitivity.map((r) => ({
      prior: t(PRIOR_KEYS[r.prior]), shapes: `${rate ? 'Gamma' : 'Beta'}(${short(r.priorA)}; ${short(r.priorB)})`, mean: num(r.mean), interval: interval(r),
      pGreater: probability(r.pGreater, lang), chosen: r.prior === b.prior ? 'attrtest__bayes-chosen' : '',
    })),
    assumption: t(rate ? 'bayesAssumptionRate' : 'bayesAssumption'),
    agreement: t(b.priorsAgree ? 'bayesPriorsAgree' : 'bayesPriorsDiffer'),
    agreementClass: b.priorsAgree ? 'attrtest__decision--keep' : 'attrtest__decision--inconclusive',
  };
}

/** Standard deviation of a posterior. @param {{ a: number, b: number }} g @param {boolean} rate */
const spread = ({ a, b }, rate) => (rate ? Math.sqrt(a) / b : Math.sqrt((a * b) / (a + b + 1)) / (a + b));

/**
 * One proportion or rate: prior and posterior density with the credible
 * interval and the reference; a flat prior on a rate is no density and has no
 * curve. Two samples: both posteriors. Null while there is nothing to show.
 * @param {BayesResult|undefined} b @param {{ testKind: string }} model @param {T} t
 * @returns {object|null} config of the scatter-chart widget
 */
export function bayesChart(b, model, t) {
  if (b?.status !== 'ok') return null;
  const rate = isRate(model.testKind);
  const pdf = rate ? gammaPdf : betaPdf;
  const one = b.groups.length === 1;
  const reference = /** @type {number} */ (b.reference);
  const [priorA, priorB] = /** @type {number[]} */ ([b.priorA, b.priorB]);
  const ends = b.groups.flatMap((g) => [g.mean - 4 * spread(g, rate), g.mean + 5 * spread(g, rate)]);
  if (one) ends.push(reference);
  const lo = Math.max(0, Math.min(...ends));
  const hi = Math.min(rate ? Infinity : 1, Math.max(...ends) * (one ? 1.02 : 1));
  const line = (/** @type {string} */ key, /** @type {string} */ name, /** @type {number} */ a, /** @type {number} */ bb, /** @type {object} */ look) => ({
    key, name, color: 'transparent', stroke: 'transparent', markerSize: 0,
    ...densityCurve((x) => pdf(x, a, bb), lo, hi), connectLine: { show: true, dash: 'solid', width: 2, ...look },
  });
  const posteriors = b.groups.map((g, i) => line(`posterior${i + 1}`,
    one ? t('bayesPosteriorCurve') : t('bayesPosteriorGroup', { group: g.name }), g.a, g.b, { color: COLORS[i] }));
  const base = { title: t('bayesChartTitle'), xLabel: t(rate ? 'bayesRate' : 'bayesProportion'), yLabel: t('bayesDensity'), showLegend: true, yMin: 0 };
  if (!one) return { ...base, series: posteriors };
  return {
    ...base,
    moduleRefLines: [{ key: 'l:reference', dir: 'v', value: reference, dash: 'dash', width: 1, color: 'var(--color-error)', label: rate ? 'λ₀' : 'p₀' }],
    moduleRefAreas: [{ key: 'a:interval', dir: 'x', min: b.lower, max: b.upper, color: 'rgba(44,95,138,0.12)', label: t('bayesIntervalShort') }],
    series: [
      ...(priorB > 0 ? [line('prior', t('bayesPriorCurve'), priorA, priorB, { dash: 'dash', color: COLORS[1] })] : []),
      ...posteriors,
    ],
  };
}
