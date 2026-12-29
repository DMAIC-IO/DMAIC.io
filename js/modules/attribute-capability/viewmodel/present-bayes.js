/**
 * D.Mike — Attribute capability: display of the Bayes view
 * (viewmodel/present-bayes.js). Pure: translator and language come in.
 */
import { formatNumber, roundTo } from '../../../core/number-format.js';
import { betaPdf, gammaPdf, densityCurve } from '../../../engines/bayes-conjugate-engine.js';
import { PRIOR_KEYS } from '../domain/tables.js';
import { percent, plain, rateLabel, refLine, NO_VALUE } from './present.js';

/** @typedef {import('../domain/bayes.js').BayesResult} BayesResult */
/** @typedef {import('./present.js').Translate} Translate */
/** @typedef {import('./present.js').ModelLike} ModelLike */

/**
 * @typedef {object} BayesDisplay
 * @property {{ key: string, help: string, label: string, value: string, sub: string, subHelp: string }[]} cards
 * @property {{ prior: string, shapes: string, mean: string, interval: string, limit: string, pMet: string, chosen: string }[]} rows
 * @property {string} assumption
 * @property {string} verdict  whether the priors agree, or what a target would add
 */

/** Prefix of the context help. */
const HELP = 'modules.attribute-capability.types.BayesResult.';

/**
 * A probability with four decimals; never a plain 0 or 1 unless it is exact.
 * @param {number|null} p @param {string} lang @returns {string}
 */
function probability(p, lang) {
  if (p === null) return NO_VALUE;
  const four = (/** @type {number} */ v) => formatNumber(v, lang, { decimals: 4 });
  if (p > 0.9999 && p < 1) return `> ${four(0.9999)}`;
  return p > 0 && p < 0.0001 ? `< ${four(0.0001)}` : four(p);
}

/**
 * The Bayes view as texts; null while there is nothing to show.
 * @param {BayesResult|null|undefined} b @param {'stable'|'unstable'|'unknown'|undefined} stability
 * @param {ModelLike} model @param {Translate} t @param {string} lang
 * @returns {BayesDisplay|null}
 */
export function presentBayes(b, stability, model, t, lang) {
  if (b?.status !== 'ok') return null;
  const share = model.kind === 'defectives';
  const bare = (/** @type {number} */ v) => (share ? percent(v, lang) : plain(v, lang));
  const rate = (/** @type {number|null} */ v) => `${bare(/** @type {number} */ (v))}${share ? ' %' : ''}`;
  const level = formatNumber(roundTo(/** @type {number} */ (b.level) * 100, 10), lang);
  const range = (/** @type {{ lower: number|null, upper: number|null }} */ r) => (
    { lower: bare(/** @type {number} */ (r.lower)), upper: bare(/** @type {number} */ (r.upper)) });
  const card = (/** @type {string} */ key, /** @type {string} */ label, /** @type {string} */ value, /** @type {string} */ sub, /** @type {string} */ subKey) => (
    { key, help: `${HELP}${key}`, label, value, sub, subHelp: `${HELP}${subKey}` });
  const cards = [
    card('limit', t('bayesLimit', { level }), rate(b.limit), t('bayesYield', { value: percent(/** @type {number} */ (b.yieldAtLeast), lang) }), 'yieldAtLeast'),
    card('mean', t('bayesMean'), rate(b.mean), t('bayesRange', { level, ...range(b) }), 'lower'),
  ];
  if (b.pMet !== null) cards.unshift(card('pMet', t('bayesPMet'), probability(b.pMet, lang), t('bayesPMissed', { value: probability(b.pMissed, lang) }), 'pMissed'));
  const agreement = b.priorsAgree ? 'bayesPriorsAgree' : 'bayesPriorsDiffer';
  const assumption = t(`bayesAssumption_${model.kind}`);
  return {
    cards,
    rows: b.sensitivity.map((r) => ({
      prior: t(PRIOR_KEYS[r.prior]),
      shapes: `${share ? 'Beta' : 'Gamma'}(${plain(r.priorA, lang)}; ${plain(r.priorB, lang)})`,
      mean: rate(r.mean),
      interval: `[${range(r).lower}; ${range(r).upper}]`,
      limit: rate(r.limit),
      pMet: probability(r.pMet, lang),
      chosen: r.prior === b.prior ? 'attr-cap__bayes-chosen' : '',
    })),
    assumption: stability === 'unstable' ? `${assumption} ${t('bayesUnstable')}` : assumption,
    verdict: t(b.priorsAgree === null ? 'bayesNoTarget' : agreement),
  };
}

/**
 * Prior and posterior density of the rate with the credible interval and the
 * target. A flat prior on a rate is no density and has no curve.
 * @param {BayesResult|null|undefined} b @param {ModelLike} model @param {Translate} t
 * @returns {object|null} config of the scatter-chart widget
 */
export function bayesChart(b, model, t) {
  if (b?.status !== 'ok') return null;
  const share = model.kind === 'defectives';
  const scale = share ? 100 : 1;
  const pdf = share ? betaPdf : gammaPdf;
  const [a, bb, mean, priorA, priorB] = /** @type {number[]} */ ([b.a, b.b, b.mean, b.priorA, b.priorB]);
  const sd = share ? Math.sqrt((a * bb) / (a + bb + 1)) / (a + bb) : Math.sqrt(a) / bb;
  const ends = [mean - 4 * sd, mean + 5 * sd, ...(b.reference === null ? [] : [b.reference * 1.02])];
  const lo = Math.max(0, Math.min(...ends)) * scale;
  const hi = (share ? Math.min(1, Math.max(...ends)) : Math.max(...ends)) * scale;
  const line = (/** @type {string} */ key, /** @type {string} */ name, /** @type {number} */ shapeA, /** @type {number} */ shapeB, /** @type {object} */ look) => ({
    key, name, color: 'transparent', stroke: 'transparent', markerSize: 0,
    ...densityCurve((x) => pdf(x / scale, shapeA, shapeB) / scale, lo, hi), connectLine: { show: true, dash: 'solid', width: 2, ...look },
  });
  return {
    title: '', showTitle: false, showLegend: true, yMin: 0,
    ...(lo === 0 ? { xMin: 0 } : {}),
    xLabel: rateLabel(model, t),
    yLabel: t('bayesDensity'),
    moduleRefLines: b.reference === null ? [] : [refLine('l:target', 'v', roundTo(b.reference * scale, 10), t('lineTarget'), 'var(--color-success)', 'dash')],
    moduleRefAreas: [{
      key: 'a:interval', dir: 'x', min: /** @type {number} */ (b.lower) * scale, max: /** @type {number} */ (b.upper) * scale,
      color: 'rgba(44,95,138,0.12)', label: t('bayesIntervalShort'),
    }],
    series: [
      ...(priorB > 0 ? [line('prior', t('bayesPriorCurve'), priorA, priorB, { dash: 'dash', color: 'var(--color-chart-2)' })] : []),
      line('posterior', t('bayesPosteriorCurve'), a, bb, { color: 'var(--color-chart-1)' }),
    ],
  };
}
