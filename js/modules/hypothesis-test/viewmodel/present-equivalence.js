/**
 * D.Mike — Hypothesis test: the display of the equivalence test (TOST)
 * (viewmodel/present-equivalence.js). Builds the decision line, the metrics,
 * the normality cards and the interval-stack config from an
 * `EquivalenceAnalysis` (domain/equivalence.js). Computes nothing.
 */
import { formatNumber, roundTo } from '../../../core/number-format.js';
import { normCard, formatters, tipper, diffSymbol } from './present.js';

/** @typedef {import('../domain/equivalence.js').EquivalenceAnalysis} EquivalenceAnalysis */
/** @typedef {import('./present.js').Metric} Metric */
/** @typedef {import('./present.js').NormCard} NormCard */
/** @typedef {import('./present.js').PresentModel} PresentModel */
/** @typedef {(key: string, params?: Record<string, unknown>) => string} Translate */

/**
 * The display model of an equivalence result (`equivDisplay` of the
 * viewmodel). All values are formatted texts in the language of the UI.
 *
 * @typedef {object} EquivDisplay
 * @property {string} decisionText  decision line: shown within the bounds, or which bound the interval reaches over
 * @property {string} decisionClass  display class of the decision
 * @property {Metric[]} metrics  method, D, SE, df, intervals, one-sided tests, p, bounds, α
 * @property {NormCard[]} normCards  normality check per sample (paired: the differences)
 * @property {string} notes  notice that the result is approximate, else empty
 * @property {{ n: number, dropped: number }} [pairInfo]  paired only: pairs and dropped rows
 */

/** Text key of the SE method per `method`. */
const METHOD_KEYS = { one: 'equivMethodOne', welch: 'equivMethodWelch', pooled: 'equivMethodPooled', paired: 'equivMethodPaired' };

/**
 * An interval as text; an open side shows −∞ or ∞.
 * @param {(v: number|null|undefined) => string} f
 * @param {Array<number|null>} ci
 * @returns {string}
 */
function fOpen(f, ci) {
  return `[${ci[0] == null ? '−∞' : f(ci[0])}; ${ci[1] == null ? '∞' : f(ci[1])}]`;
}

/**
 * The decision line. The bounds are user input and keep their own precision
 * (no padding to four decimals); p has four decimals.
 * @param {EquivalenceAnalysis} a @param {Translate} t
 * @param {(v: number|null|undefined) => string} f  number with four decimals
 * @param {(v: number|null|undefined) => string} fb  bound in its own precision
 * @returns {string}
 */
function decisionTextOf(a, t, f, fb) {
  const { lower, upper } = a.bounds;
  const p = f(a.p);
  if (a.decision === 'equivalent') {
    if (a.hypothesis === 'greater') return t('equivPassedGreater', { lo: fb(lower), p });
    if (a.hypothesis === 'less') return t('equivPassedLess', { hi: fb(upper), p });
    return t('equivPassed', { lo: fb(lower), hi: fb(upper), p });
  }
  // One-sided: name the claim that was not shown, never „Gleichwertigkeit“.
  if (a.hypothesis === 'greater') return t('equivFailedGreater', { lo: fb(lower), p });
  if (a.hypothesis === 'less') return t('equivFailedLess', { hi: fb(upper), p });
  const lo = a.crosses.includes('lower');
  const hi = a.crosses.includes('upper');
  if (lo && hi) return t('equivFailed', { bounds: t('equivCrossBoth', { lower: fb(lower), upper: fb(upper) }) });
  if (lo) return t('equivFailed', { bounds: t('equivCrossLower', { value: fb(lower) }) });
  if (hi) return t('equivFailed', { bounds: t('equivCrossUpper', { value: fb(upper) }) });
  return t('equivFailedPlain', { p });
}

/**
 * The display model of an equivalence analysis.
 * @param {EquivalenceAnalysis} a  result of `analyze()` with `kind: 'equivalence'`
 * @param {Translate} t  translator of the module
 * @param {PresentModel} model  configuration (test type)
 * @param {string} [lang]  app language for the numbers (`de` | `en`)
 * @returns {EquivDisplay}
 */
export function presentEquivalence(a, t, model, lang = 'en') {
  const { f } = formatters(lang);
  const tip = tipper(t);
  const pass = (/** @type {number|null} */ p) => (p != null && p < a.alpha ? 'hyptest__metric-value--success' : 'hyptest__metric-value--danger');
  const level = (/** @type {number} */ x) => formatNumber(roundTo(x * 100, 1), lang);
  const method = METHOD_KEYS[a.method];
  const fb = (/** @type {number|null|undefined} */ v) => (v == null ? '–' : formatNumber(v, lang));

  /** @type {Metric[]} */
  const metrics = [
    {
      label: t('testMethod'), value: method ? `${a.route.name} (${t(method)})` : a.route.name,
      algoId: a.route.algoId ?? '', valueClass: 'hyptest__metric-value--sm', title: t('tipEquivMethod'),
    },
    { label: 'D', value: f(a.diff), valueClass: '', title: t('tipEquivDiff', { d: diffSymbol(model.testType) }), algoId: '' },
    { label: 'SE', value: f(a.se), valueClass: '', title: t('tipEquivSe'), algoId: '' },
    { label: t('common.sym.df'), value: a.df % 1 ? f(a.df, 1) : String(a.df), valueClass: '', title: tip('df'), algoId: '' },
    { label: t('equivCiLabel', { level: level(a.ciLevel) }), value: fOpen(f, a.ci), valueClass: 'hyptest__metric-value--sm', title: t('tipEquivCi'), algoId: '' },
    { label: t('ciMinitabLabel', { level: level(1 - a.alpha) }), value: fOpen(f, a.ciMinitab), valueClass: 'hyptest__metric-value--sm', title: t('tipCiMinitab'), algoId: '' },
  ];
  if (a.tLower != null) {
    metrics.push({ label: 't_L', value: f(a.tLower), valueClass: '', title: t('tipEquivTLower'), algoId: '' });
    metrics.push({ label: 'p_L', value: f(a.pLower), valueClass: pass(a.pLower), title: t('tipEquivPLower'), algoId: '' });
  }
  if (a.tUpper != null) {
    metrics.push({ label: 't_U', value: f(a.tUpper), valueClass: '', title: t('tipEquivTUpper'), algoId: '' });
    metrics.push({ label: 'p_U', value: f(a.pUpper), valueClass: pass(a.pUpper), title: t('tipEquivPUpper'), algoId: '' });
  }
  metrics.push(
    { label: t('common.sym.p'), value: f(a.p), valueClass: pass(a.p), title: t('tipEquivP'), algoId: '' },
    { label: t('equivBoundsLabel'), value: fOpen(fb, [a.bounds.lower, a.bounds.upper]), valueClass: 'hyptest__metric-value--sm', title: t('tipEquivBounds'), algoId: '' },
    { label: t('symAlpha'), value: formatNumber(a.alpha, lang), valueClass: '', title: tip('α'), algoId: '' },
  );

  const isPaired = model.testType === 'paired';
  /** @type {EquivDisplay} */
  const display = {
    decisionText: decisionTextOf(a, t, f, fb),
    decisionClass: a.decision === 'equivalent' ? 'hyptest__decision--accept' : 'hyptest__decision--reject',
    metrics,
    normCards: a.samples.map((s, i) => normCard(isPaired ? t('differences') : `S${i + 1}`, s, a.alpha, t, tip, lang)),
    notes: a.notes.map((w) => t(w.code, { n: w.values.n })).join(' '),
  };
  if (a.pairInfo) display.pairInfo = a.pairInfo;
  return display;
}

/**
 * Config of the equivalence plot (`interval-stack`): one row with the CI and
 * the estimate D, the band [L; U] behind it (open where a bound is missing),
 * a reference line at 0. The x domain covers L, U, 0 and both CI ends with a
 * 10 % margin; an open CI side runs to the plot edge.
 * @param {EquivalenceAnalysis|{ kind?: string }|null|undefined} a
 * @param {Translate} t
 * @returns {object|null}  null unless `a` is an equivalence result
 */
export function equivalenceChart(a, t) {
  if (!a || a.kind !== 'equivalence') return null;
  const r = /** @type {EquivalenceAnalysis} */ (a);
  const { lower, upper } = r.bounds;
  const points = [lower, upper, 0, r.ci[0], r.ci[1], r.diff].filter((v) => v != null && Number.isFinite(v));
  const lo = Math.min(...points);
  const hi = Math.max(...points);
  const pad = (hi - lo || Math.abs(hi) || 1) * 0.1;
  const xDomain = [lo - pad, hi + pad];
  return {
    xDomain,
    xLabel: t('equivChartXLabel'),
    reference: { value: 0, label: '0' },
    band: { lo: lower, hi: upper },
    rows: [{
      segments: [{
        lo: r.ci[0] ?? xDomain[0], hi: r.ci[1] ?? xDomain[1], hit: r.decision === 'equivalent', mark: r.diff,
      }],
    }],
  };
}
