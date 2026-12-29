/**
 * D.Mike — Attribute capability: display (viewmodel/present.js)
 *
 * Pure functions from the analysis to cards, status and chart configurations.
 * `t` translates within the module. Defectives are shown in percent, defects
 * as defects per unit.
 */
import { formatNumber, roundTo } from '../../../core/number-format.js';
import { targetRate } from '../domain/analyze.js';

/** Prefix of the context help of the figures. */
const HELP = 'modules.attribute-capability.types.Result.';
/** Points a chart needs. */
const MIN_POINTS = 2;
/** Shown for a figure without a finite value. */
export const NO_VALUE = '—';

/** @typedef {import('../domain/model.js').Estimate} Estimate */
/** @typedef {import('../domain/model.js').Point} Point */
/** @typedef {import('../domain/model.js').Analysis & { points?: Point[] }} Analysis */
/** @typedef {(key: string, params?: object) => string} Translate */
/** @typedef {{ key: string, help: string, label: string, value: string, sub: string, note: string }} FigureCard */
/** @typedef {{ kind: 'defectives'|'defects', unitName: string, target: any }} ModelLike */

/**
 * Decimals that keep `digits` significant digits; large numbers get none.
 * @param {number} v @param {number} digits
 * @returns {number}
 */
function decimalsFor(v, digits) {
  if (v === 0 || !Number.isFinite(v)) return 0;
  return Math.max(0, digits - 1 - Math.floor(Math.log10(Math.abs(v))));
}

/** @param {number} v @param {string} lang @returns {string} four significant digits without trailing zeros */
export const plain = (v, lang) => formatNumber(roundTo(v, decimalsFor(v, 4)), lang);

/**
 * A share in percent. Close to 100 % the distance to 100 decides the decimals,
 * so a yield below 100 % never reads as 100 %.
 * @param {number} v share, 0 to 1
 * @param {string} lang
 * @returns {string}
 */
export function percent(v, lang) {
  const p = v * 100;
  const distance = v > 0.5 ? roundTo((1 - v) * 100, 12) : p;
  return formatNumber(roundTo(p, decimalsFor(distance, 4)), lang);
}

/** @param {number} v @param {string} lang @returns {string} */
const zText = (v, lang) => formatNumber(v, lang, { decimals: 4 });

/**
 * The unit the figures refer to.
 * @param {{ unitName: string }} model @param {Translate} t
 * @returns {string}
 */
export const unitOf = (model, t) => model.unitName.trim() || t('unitDefault');

/**
 * The interval as text; a bound without a finite value leaves "at least" or "at most".
 * @param {Estimate} e @param {(v: number) => string} text @param {string} level @param {Translate} t
 * @returns {string}
 */
function intervalText(e, text, level, t) {
  if (e.lower !== null && e.upper !== null) return t('ciRange', { level, lower: text(e.lower), upper: text(e.upper) });
  if (e.lower !== null) return t('ciAtLeast', { level, bound: text(e.lower) });
  return e.upper !== null ? t('ciAtMost', { level, bound: text(e.upper) }) : '';
}

/**
 * The cards of the figures; empty without a result.
 * @param {Analysis|null|undefined} analysis @param {ModelLike} model @param {Translate} t @param {string} lang
 * @returns {FigureCard[]}
 */
export function figureCards(analysis, model, t, lang) {
  const r = analysis?.result;
  if (!r) return [];
  const unit = unitOf(model, t);
  const level = formatNumber(r.confidence, lang);
  const share = model.kind === 'defectives';
  /**
   * @param {string} key @param {string} help @param {string} label @param {Estimate} e
   * @param {(v: number, lang: string) => string} text @param {string} [suffix]
   */
  const card = (key, help, label, e, text, suffix = '') => ({
    key,
    help: `${HELP}${help}`,
    label,
    value: e.value === null ? NO_VALUE : `${text(e.value, lang)}${suffix}`,
    sub: intervalText(e, (v) => text(v, lang), level, t),
    note: '',
  });
  const shifted = r.sigmaLevelShifted.value;
  return [
    card('rate', 'rate', t(`cardRate_${model.kind}`, { unit }), r.rate, share ? percent : plain, share ? ' %' : ''),
    card('ppm', 'ppm', t('cardPpm', { unit }), r.ppm, (v, l) => (v >= 1000 ? formatNumber(v, l, { decimals: 0 }) : plain(v, l))),
    card('yield', 'yield', t('cardYield', { unit }), r.yield, percent, ' %'),
    { ...card('z', 'z', t('cardZ'), r.z, zText), note: t('shiftedLine', { value: shifted === null ? NO_VALUE : zText(shifted, lang) }) },
  ];
}

/**
 * The judgement with the stability next to it; `null` without a target.
 * Success only for a met target of a stable process.
 * @param {Pick<Analysis, 'judgement'|'stability'>|null|undefined} analysis @param {Translate} t
 * @returns {{ text: string, cls: 'good'|'warn'|'bad' }|null}
 */
export function statusOf(analysis, t) {
  if (!analysis?.judgement) return null;
  const { judgement, stability } = analysis;
  const stable = stability === 'stable';
  const text = stable ? t(`judge_${judgement}`) : `${t(`judge_${judgement}`)} · ${t(`stability_${stability}`)}`;
  if (judgement === 'missed') return { text, cls: 'bad' };
  return { text, cls: judgement === 'met' && stable ? 'good' : 'warn' };
}

/**
 * Points and scale of the charts; `null` below two points.
 * @param {Analysis|null|undefined} analysis @param {ModelLike} model
 * @returns {{ points: Point[], result: any, scale: (v: number) => number }|null}
 */
function chartData(analysis, model) {
  const points = analysis?.points ?? [];
  if (!analysis?.result || points.length < MIN_POINTS) return null;
  const scale = model.kind === 'defectives' ? (/** @type {number} */ v) => roundTo(v * 100, 10) : (/** @type {number} */ v) => v;
  return { points, result: analysis.result, scale };
}

/** @param {ModelLike} model @param {Translate} t @returns {string} axis label of the rate */
export const rateLabel = (model, t) => t(`axisRate_${model.kind}`, { unit: unitOf(model, t) });

/** Parts every chart of the module shares. */
const FRAME = { title: '', showTitle: false, showLegend: false };

/**
 * A line the module computes.
 * @param {string} key @param {'h'|'v'} dir @param {number} value @param {string} label @param {string} color @param {string} dash
 */
export const refLine = (key, dir, value, label, color, dash) => ({ key, dir, value, label, color, dash, width: 1.5, showLabel: true });

/**
 * p or u chart of the rows.
 * @param {Analysis|null|undefined} analysis @param {ModelLike} model @param {Translate} t
 * @returns {object|null}
 */
export function controlChartOf(analysis, model, t) {
  const d = chartData(analysis, model);
  if (!d) return null;
  return {
    ...FRAME,
    xLabel: t('axisRow'),
    yLabel: rateLabel(model, t),
    values: d.points.map((p) => d.scale(p.rate)),
    labels: d.points.map((p) => String(p.row)),
    cl: d.points.map(() => d.scale(d.result.rate.value)),
    ucl: d.points.map((p) => d.scale(p.ucl)),
    lcl: d.points.map((p) => d.scale(p.lcl)),
    violationIndices: d.points.flatMap((p, i) => (p.signal ? [i] : [])),
    usl: null,
    lsl: null,
    showZones: false,
  };
}

/**
 * The rate of all rows so far, with the overall rate and its interval.
 * @param {Analysis|null|undefined} analysis @param {ModelLike} model @param {Translate} t
 * @returns {object|null}
 */
export function cumulativeChartOf(analysis, model, t) {
  const d = chartData(analysis, model);
  if (!d) return null;
  const { rate } = d.result;
  return {
    ...FRAME,
    xLabel: t('axisRow'),
    yLabel: rateLabel(model, t),
    xMin: 0,
    series: [{
      key: 'cumulative', name: t('seriesCumulative'), color: 'var(--color-accent)',
      x: d.points.map((p) => p.row), y: d.points.map((p) => d.scale(p.cumulative)),
      connectLine: { show: true },
    }],
    moduleRefLines: [
      refLine('l:rate', 'h', d.scale(rate.value), t('lineRate'), 'var(--color-success)', 'solid'),
      refLine('l:lower', 'h', d.scale(rate.lower), t('lineLower'), 'var(--color-info)', 'dash'),
      refLine('l:upper', 'h', d.scale(rate.upper), t('lineUpper'), 'var(--color-info)', 'dash'),
    ],
  };
}

/**
 * The rate against the sample size; `null` when all sizes are equal.
 * @param {Analysis|null|undefined} analysis @param {ModelLike} model @param {Translate} t
 * @returns {object|null}
 */
export function sizeChartOf(analysis, model, t) {
  const d = chartData(analysis, model);
  if (!d || d.points.every((p) => p.size === d.points[0].size)) return null;
  return {
    ...FRAME,
    xLabel: t('axisSize', { unit: unitOf(model, t) }),
    yLabel: rateLabel(model, t),
    series: [{
      key: 'rows', name: t('seriesRows'), color: 'var(--color-accent)',
      x: d.points.map((p) => p.size), y: d.points.map((p) => d.scale(p.rate)),
    }],
    moduleRefLines: [refLine('l:rate', 'h', d.scale(d.result.rate.value), t('lineRate'), 'var(--color-success)', 'solid')],
  };
}

/**
 * Distribution of the rates per row, with the target if set.
 * @param {Analysis|null|undefined} analysis @param {ModelLike} model @param {Translate} t
 * @returns {object|null}
 */
export function histogramOf(analysis, model, t) {
  const d = chartData(analysis, model);
  if (!d) return null;
  const target = targetRate(model);
  return {
    ...FRAME,
    xLabel: rateLabel(model, t),
    yLabel: t('axisFrequency'),
    // A series draws counts; plain `data` would draw densities.
    series: [{
      key: 'rows', name: t('seriesRows'), values: d.points.map((p) => d.scale(p.rate)),
      fillColor: 'color-mix(in srgb, var(--color-accent) 60%, transparent)', borderColor: 'var(--color-accent)', borderWidth: 1, showNormalCurve: false,
    }],
    moduleRefLines: target === null ? [] : [refLine('l:target', 'v', d.scale(target), t('lineTarget'), 'var(--color-success)', 'dash')],
  };
}
