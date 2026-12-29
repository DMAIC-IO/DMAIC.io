/**
 * D.Mike — Process Capability: Rechnung. Rein.
 *
 * Aus dem Model und einem Spaltenleser (`readerOf(model, src)`) das Ergebnis
 * der Engine, die Wahl des Schätzers und ein optionaler Hinweis (i18n-Schlüssel
 * mit Parametern, nie Text). Kein DOM, kein i18n.
 */

import { validate, analyze as engineAnalyze } from '../../../engines/process-capability-engine.js';
import {
  splitSubgroups, alignValuesAndIds, validMethods, defaultMethod, SigmaWithinError,
  SUBGROUP_METHODS,
} from '../../../engines/sigma-within-engine.js';
import { boxCoxCapability, quantileCapability } from '../../../engines/nonnormal-capability-engine.js';
import { boxCox } from '../../../engines/box-cox-engine.js';
import { applicability, checkFit, fitOf, isDistribution, lambdaOf, suggest } from './evaluate.js';
import { chartGroups, controlCharts, stabilityOf } from './stability.js';
import { subgroupAllowed } from './columns.js';
import { parseNumeric } from '../../../core/datagrid/datagrid-utils.js';
import { rowsReader } from '../../../core/include-totals.js';
import { sourceColumns } from '../../../core/source-columns.js';

/** @typedef {{ values: (ref: object) => any[]|null, name: (ref: object) => string|null }} Read */
/** @typedef {{ key: string, params: Record<string, any> }} Hint */

/** SigmaWithinError code → hint key. */
const WITHIN_ERROR_HINT = {
  subgroupTooLarge: 'errWithinSubgroupTooLarge',
  spanTooLarge: 'errWithinSpanTooLarge',
};

/** @param {unknown} v @returns {number|null} */
const finiteOrNull = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** @param {unknown} v @returns {number|null} a number as is, anything else as the worksheet reads it */
function toNumber(v) {
  if (typeof v === 'boolean') return null;
  const n = typeof v === 'number' ? v : parseNumeric(v);
  return n === null || !Number.isFinite(n) ? null : n;
}

/** @param {any[]} arr @returns {number[]} */
function numbers(arr) {
  return arr.map(toNumber).filter((v) => v !== null);
}

/** Below this share of the largest value a σ is rounding noise of equal values. */
const NO_SPREAD = 1e-12;

/** What the normal evaluation has in place of the keys of the others. */
const NORMAL_EXTRAS = Object.freeze({
  evaluation: 'normal', basis: 'cpk', lslNatural: false, quantiles: null, fitParams: null, transformed: null,
});

/**
 * Confidence level as a fraction (0 < c < 1) from the input in percent;
 * without a usable value 95 percent. From 100 percent up no interval exists:
 * stored values of that kind compute with 99.99 and `limited` says so.
 * @param {number|null|undefined} percent
 * @returns {{ fraction: number, limited: boolean }}
 */
function confidenceOf(percent) {
  const raw = finiteOrNull(percent);
  if (raw === null || raw <= 0) return { fraction: 0.95, limited: false };
  if (raw >= 100) return { fraction: 0.9999, limited: true };
  return { fraction: raw / 100, limited: false };
}

/**
 * Hint for a failed engine check (`modules.process-capability.<key>`).
 * @param {{ errorKey: string|null, errorVars: object|null }} check
 * @returns {Hint}
 */
function hintOf({ errorKey, errorVars }) {
  const key = String(errorKey);
  return { key: key.slice(key.lastIndexOf('.') + 1), params: errorVars ?? {} };
}

/**
 * Why Cp and Cpk do not exist for a result: no spread at all, or none that
 * the chosen estimator sees (a median moving range of 0, constant subgroups).
 * After Box-Cox the spread is judged on the transformed scale and only against
 * rounding: far from 0 a negative λ leaves a tiny but exact spread around a
 * large mean, and `applicability` has already ruled out lost precision.
 * @param {{ xmin: number, xmax: number, sigmaWithin: number|null, transformed?: { lambda: number, sigmaWithin: number }|null }} r
 * @returns {Hint|null}
 */
function spreadHint(r) {
  if (r.xmin === r.xmax) return { key: 'errNoSpread', params: {} };
  if (r.transformed) {
    const { lambda, sigmaWithin } = r.transformed;
    const size = Math.max(Math.abs(boxCox(r.xmin, lambda)), Math.abs(boxCox(r.xmax, lambda)));
    return sigmaWithin > 8 * Number.EPSILON * size ? null : { key: 'errNoWithinSpread', params: {} };
  }
  const scale = Math.max(Math.abs(r.xmin), Math.abs(r.xmax));
  return (r.sigmaWithin ?? 0) > NO_SPREAD * scale ? null : { key: 'errNoWithinSpread', params: {} };
}

/**
 * Beispieldaten erzwingen die feste Größe; eine Verteilung kennt keine
 * Untergruppen, dort zählt jede Zahl der Messspalte.
 * @param {any} model @returns {'size'|'column'}
 */
function effectiveMode(model) {
  return model.embeddedValues || isDistribution(model.params.evaluation) ? 'size' : model.params.subgroupMode;
}

/** @param {any} model @returns {number} Untergruppengröße als positive ganze Zahl. */
function subgroupSizeValue(model) {
  const n = Math.trunc(Number(model.params.subgroupSize));
  return Number.isFinite(n) && n >= 1 ? n : 1;
}

/** @param {any} model @returns {number} Spanne der gleitenden Spannweite, 2 bis 100. */
function mrSpanValue(model) {
  const n = Number(model.params.mrSpan);
  return Number.isInteger(n) && n >= 2 && n <= 100 ? n : 2;
}

/**
 * The chosen columns the analysis reads: the subgroup IDs only in column mode.
 * @param {any} model
 * @returns {any[]} column references, `null` for an open choice
 */
export function columnsOf(model) {
  if (model.embeddedValues) return [];
  return effectiveMode(model) === 'column' ? [model.columnRef, model.subgroupColumnRef] : [model.columnRef];
}

/**
 * The column reader of the analysis. A value and its subgroup ID share the
 * row; total rows of linked tables are empty in both unless `includeTotals`.
 * @param {any} model
 * @param {import('../../../core/source-reader.js').Source} src
 * @returns {ReturnType<typeof sourceColumns>}
 */
export const readerOf = (model, src) => sourceColumns(rowsReader(src, columnsOf(model), model.includeTotals));

/**
 * Werte und, im Modus Spalte, die dazu ausgerichteten Untergruppen-IDs.
 * Beispieldaten haben Vorrang.
 * @param {any} model
 * @param {Read} read
 * @returns {{ values: number[], ids: string[]|null, missingIds: boolean }}
 */
function analysisInput(model, read) {
  const column = (ref) => read.values(ref) ?? [];
  if (effectiveMode(model) !== 'column') {
    if (model.embeddedValues) return { values: numbers(model.embeddedValues), ids: null, missingIds: false };
    if (!model.columnRef) return { values: [], ids: null, missingIds: false };
    return { values: numbers(column(model.columnRef)), ids: null, missingIds: false };
  }
  if (!model.columnRef) return { values: [], ids: null, missingIds: false };
  const a = model.columnRef;
  const b = model.subgroupColumnRef;
  if (!b || !subgroupAllowed(a, b)) return { values: [], ids: null, missingIds: true };
  const aligned = alignValuesAndIds(column(a).map(toNumber), column(b));
  return { values: aligned.values, ids: aligned.ids, missingIds: false };
}

/**
 * Die Werte, mit denen `analyze` rechnet: Beispieldaten, sonst die Zahlen der
 * Messspalte (im Modus Spalte die zu den IDs ausgerichteten), sonst leer.
 * @param {any} model
 * @param {Read} read
 * @returns {number[]}
 */
export function inputValues(model, read) {
  return analysisInput(model, read).values;
}

/** @param {number[][]} groups @param {any} result @returns {import('./stability.js').Charts|null} */
function chartsFor(groups, result) {
  const input = chartGroups(groups, result);
  return controlCharts(input.groups, input);
}

/**
 * The control charts for a result, from the same values and subgroups.
 * @param {any} model
 * @param {Read} read
 * @param {any} result result of `analyze`
 * @returns {import('./stability.js').Charts|null} `null` without a result or with subgroups too large for a chart
 */
export function chartsOf(model, read, result) {
  if (!result) return null;
  const { values, ids } = analysisInput(model, read);
  return chartsFor(splitSubgroups(values, ids ? { ids } : { size: subgroupSizeValue(model) }), result);
}

/** Offered estimators for these groups and the active one. */
function chooseMethod(groups, stored) {
  const methods = validMethods(groups);
  return { methods, method: methods.includes(stored) ? stored : defaultMethod(groups) };
}

/** Check, stability, suggestion and λ while there is no result. */
const NO_CHECK = Object.freeze({ check: null, stability: null, suggestion: null, lambda: null });

/** @param {any} p params of the model @returns {{ lsl: number|null, usl: number|null, target: number|null }} */
function limitsOf(p) {
  return { lsl: finiteOrNull(p.lsl), usl: finiteOrNull(p.usl), target: finiteOrNull(p.target) };
}

/** @param {number[]} values @returns {boolean} */
const allEqual = (values) => values.every((v) => v === values[0]);

/**
 * The analysis with a fitted distribution. It knows no subgroups and no
 * estimator, so there is none to choose.
 * @param {any} model
 * @param {Read} read
 * @returns {ReturnType<typeof analyze>}
 */
function analyzeDistribution(model, read) {
  const none = (extra = {}) => ({ result: null, method: '', methods: [], hint: null, empty: false, ...NO_CHECK, ...extra });
  if (!model.columnRef && !model.embeddedValues) return none({ empty: true });
  const { values } = analysisInput(model, read);
  const { evaluation } = model.params;
  const params = limitsOf(model.params);
  if (values.length === 0) return none({ hint: { key: 'errTooFewValues', params: { n: 0 } } });
  const check = validate(params, values);
  if (!check.valid) return none({ hint: hintOf(check) });
  if (allEqual(values)) return none({ hint: { key: 'errNoSpread', params: {} } });
  const reason = applicability(values, { ...params, evaluation, boxcoxLambda: null });
  if (reason) return none({ hint: reason });
  const fit = /** @type {{ params: Record<string, number> }} */ (fitOf(values, evaluation));
  const result = quantileCapability({ ...params, distribution: evaluation, params: fit.params }, values);
  if (result.Ppk === null) return none({ hint: { key: 'errFitFailed', params: {} } });
  return none({ result, check: checkFit(values, evaluation, null), stability: stabilityOf(chartsFor([values], result)) });
}

/**
 * Die Fähigkeitsanalyse für ein Model.
 * @param {any} model
 * @param {Read} read - `readerOf(model, src)`
 * @returns {{ result: object|null, methods: string[], method: string, hint: Hint|null, empty: boolean,
 *   check: import('./evaluate.js').Check|null, stability: import('./stability.js').Stability|null, suggestion: import('./evaluate.js').Suggestion|null, lambda: number|null }}
 */
export function analyze(model, read) {
  if (isDistribution(model.params.evaluation)) return analyzeDistribution(model, read);
  const boxcox = model.params.evaluation === 'boxcox';
  const stored = model.params.withinMethod;
  const size = subgroupSizeValue(model);
  // Without data the method list follows the settings alone (ID column →
  // subgroups, fixed size n → subgroups for n ≥ 2).
  const placeholder = [new Array(effectiveMode(model) === 'column' ? 2 : size).fill(0)];
  let { methods, method } = chooseMethod(placeholder, stored);
  const none = (extra = {}) => ({ result: null, method, methods, hint: null, empty: false, ...NO_CHECK, ...extra });

  if (!model.columnRef && !model.embeddedValues) return none({ empty: true });
  const { values, ids, missingIds } = analysisInput(model, read);
  let hint = missingIds ? { key: 'subgroupColumnMissing', params: {} } : null;
  if (values.length === 0) return none({ hint: hint ?? { key: 'errTooFewValues', params: { n: 0 } } });

  const groups = ids ? splitSubgroups(values, { ids }) : splitSubgroups(values, { size });
  ({ methods, method } = chooseMethod(groups, stored));
  if (stored && stored !== method) {
    hint = {
      key: 'methodFallbackHint',
      params: { method: stored, kind: SUBGROUP_METHODS.includes(stored) ? 'kindSubgroups' : 'kindIndividuals', fallback: method },
    };
  }

  const p = model.params;
  const confidence = confidenceOf(p.confidence);
  /** @type {ReturnType<typeof limitsOf> & Record<string, any>} */
  const params = {
    ...limitsOf(p),
    confidence: confidence.fraction,
    withinMethod: method,
    unbiased: p.unbiased !== false,
    mrSpan: mrSpanValue(model),
  };
  if (ids) params.subgroupIds = ids;
  else params.subgroupSize = size;

  const check = validate(params, values);
  if (!check.valid) return none({ hint: hintOf(check) });
  if (boxcox) {
    const reason = allEqual(values) ? { key: 'errNoSpread', params: {} } : applicability(values, { ...params, evaluation: 'boxcox', boxcoxLambda: p.boxcoxLambda });
    if (reason) return none({ hint: reason });
  }
  try {
    const lambda = boxcox ? lambdaOf(values, p.boxcoxLambda) : null;
    const result = lambda === null ? { ...engineAnalyze(params, values), ...NORMAL_EXTRAS } : boxCoxCapability(params, lambda, values);
    const flat = spreadHint(result);
    if (flat) return none({ hint: flat });
    if (confidence.limited) hint ??= { key: 'confidenceHint', params: {} };
    const check = checkFit(values, boxcox ? 'boxcox' : 'normal', lambda);
    const suggestion = !boxcox && check.status === 'violated' ? suggest(values, params) : null;
    const stability = stabilityOf(chartsFor(groups, result));
    return { result, method, methods, hint, empty: false, check, stability, suggestion, lambda };
  } catch (e) {
    if (!(e instanceof SigmaWithinError)) throw e;
    return none({ hint: { key: WITHIN_ERROR_HINT[e.code] || 'errWithinMethodInvalid', params: {} } });
  }
}

/**
 * Text of an analysis hint.
 * @param {Hint|null} hint
 * @param {(key: string, params?: object) => string} t - translator relative to the module namespace
 * @returns {string}
 */
export function formatHint(hint, t) {
  if (!hint) return '';
  if (hint.key !== 'methodFallbackHint') return t(hint.key, hint.params);
  const name = (k) => t(`withinMethodNames.${k}`);
  return t(hint.key, { method: name(hint.params.method), kind: t(hint.params.kind), fallback: name(hint.params.fallback) });
}

/** Suggestion → text key; a distribution shares one text that names it. */
const SUGGESTION_KEY = { boxcox: 'suggestBoxcox', tryBoxcox: 'suggestTryBoxcox', notPositive: 'suggestNotPositive', limits: 'suggestLimits', none: 'suggestNone' };

/**
 * Text of a violated check with the suggestion, `null` if nothing is violated.
 * @param {{ check: import('./evaluate.js').Check|null, suggestion: string|null }} analysis
 * @param {string} evaluation
 * @param {(key: string, params?: object) => string} t - translator relative to the module namespace
 * @returns {string|null}
 */
export function formatWarning({ check, suggestion }, evaluation, t) {
  if (check?.status !== 'violated') return null;
  const nameOf = (/** @type {string} */ id) => t(`evaluationNames.${id}`);
  if (evaluation === 'boxcox') return t('warnBoxcox');
  if (isDistribution(evaluation)) return t('warnDistribution', { name: nameOf(evaluation) });
  if (!suggestion) return t('warnNormal');
  const key = /** @type {Record<string, string>} */ (SUGGESTION_KEY)[suggestion];
  return `${t('warnNormal')} ${key ? t(key) : t('suggestDistribution', { name: nameOf(suggestion) })}`;
}

/**
 * Vertical reference lines for the spec limits and the target, keyed by
 * role (`l:lsl`, `l:usl`, `l:target`) so legend settings survive new limits.
 * @param {{hasLsl: boolean, lsl: number, hasUsl: boolean, usl: number, targetVal: number|null}} r
 * @param {(key: string) => string} t - translator for global keys (common.sym.*)
 * @returns {object[]} histogram refLines
 */
export function specRefLines(r, t) {
  const line = (key, value, label, color) => ({ key, dir: 'v', value, label, color, dash: 'dash', width: 1.5, showLabel: true });
  const out = [];
  if (r.hasLsl) out.push(line('l:lsl', r.lsl, t('common.sym.lsl'), 'var(--color-error)'));
  if (r.hasUsl) out.push(line('l:usl', r.usl, t('common.sym.usl'), 'var(--color-error)'));
  if (r.targetVal != null) out.push(line('l:target', r.targetVal, t('common.sym.target'), 'var(--color-success)'));
  return out;
}
