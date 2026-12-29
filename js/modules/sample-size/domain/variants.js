/**
 * D.Mike — Stichprobenumfang: Register der Varianten.
 *
 * Kategorie und Testtyp wählen eine Variante; jede hat eigene Effektangaben
 * (Regel M6). Das Literal `effect` im Model-Schema muss genau diese
 * Schlüssel tragen (Unit-Test). Rein, ohne DOM und i18n.
 */
import {
  powerChiSquare, powerFTest, powerOneSampleT, powerTwoSampleT,
} from '../../../engines/hypothesis-test-engine.js';
import {
  powerOneProportion, powerTwoProportions, powerOneRate, powerTwoRates,
  exactPowerOneProportion, exactPowerOneRate,
} from '../../../engines/attribute-power-engine.js';
import { powerOneWayAnova, powerFactorial, factorialDesign } from '../../../engines/design-power-engine.js';

/** Obergrenze der Suche nach n bei Varianzen und Mittelwerten. */
export const N_CAP = 5000;

/** Obergrenze bei Anteilen und Raten: seltene Fehler brauchen weit mehr Teile. */
export const N_CAP_COUNTS = 1_000_000;

/** Die Differenz zweier Eingaben ohne Rundungsrest (0,03 − 0,01 = 0,02). @param {number} a @param {number} b */
const difference = (a, b) => Number((a - b).toPrecision(12));

/**
 * @typedef {'varianceOne'|'varianceTwo'|'mean'|'proportionOne'|'proportionTwo'|'rateOne'|'rateTwo'|'paired'|'anova'|'factorial'} VariantId
 * @typedef {'variance'|'mean'|'proportion'|'rate'|'paired'|'anova'|'factorial'} Category
 * @typedef {'chi-square-variance'|'f-test'|'one-sample-t-test'|'two-sample-t-test'|'one-proportion'|'two-proportion'|'poisson-rate-one'|'poisson-rate-two'|'paired-t-test'|'one-way-anova'|'doe-planner'} AlgoId
 * @typedef {'two-sided'|'greater'|'less'} Direction
 * @typedef {(n: number) => number} PowerFn
 * @typedef {'sample'|'group'|'pair'|'replicate'} Unit what n counts
 * @typedef {Record<string, any>} Params the effect inputs: numbers, `terms` a choice
 */

/** @typedef {'varianceRatio'|'cohensD'|'difference'|'cohensDz'|'cohensF'|'effectRatio'} EffectKey */

/**
 * @typedef {object} Variant
 * @property {readonly string[]} params Schlüssel der Effektangaben unter `effect.<id>`
 * @property {EffectKey} effectKey Name der Effektgröße (i18n-Schlüssel)
 * @property {(p: Params) => number} effectValue Effektgröße aus den Angaben
 * @property {(p: Params, two: boolean, alpha: number, dir: Direction) => PowerFn} powerFn
 * @property {(p: Params) => number} [signedEffect] Effekt mit Vorzeichen, 0 für keinen; fehlt, wenn er der Richtung nie widerspricht
 * @property {CountVariant} [counts] nur bei Anteilen und Raten
 * @property {number} [nMin] smallest n searched, with a search by bisection; without it the search of variances and means
 * @property {Unit} [unit] what n counts; without it a sample or, with two samples, a group
 * @property {(p: Params) => number} [perN] observations or runs per n; without it 1, with two samples 2
 * @property {boolean} [singleType] the category has no choice of one or two samples
 * @property {boolean} [undirected] the test has no direction (F-test)
 * @property {(p: Params) => boolean} [impossible] the inputs describe no usable design
 */

/**
 * Was nur Zählwerte haben: Suche bis `N_CAP_COUNTS` ab n = 1, exakte Power
 * (eine Stichprobe) oder erwartete Ereignisse (zwei Stichproben).
 * @typedef {object} CountVariant
 * @property {(n: number, p: Params, alpha: number, dir: Direction) => number} [exactPower]
 * @property {(p: Params) => number} [eventsPerUnit] kleinste erwartete Zahl von Ereignissen (bei Anteilen auch Nicht-Ereignissen) je Einheit
 */

/** @type {Readonly<Record<VariantId, Variant>>} */
export const VARIANTS = Object.freeze({
  varianceOne: Object.freeze({
    params: Object.freeze(['sigma0', 'sigmaAlt']),
    effectKey: 'varianceRatio',
    effectValue: (p) => (p.sigmaAlt * p.sigmaAlt) / (p.sigma0 * p.sigma0),
    signedEffect: (p) => (p.sigmaAlt * p.sigmaAlt) / (p.sigma0 * p.sigma0) - 1,
    powerFn: (p, _two, alpha, dir) => {
      const s0 = p.sigma0 * p.sigma0;
      const s1 = p.sigmaAlt * p.sigmaAlt;
      return (n) => powerChiSquare(n, s0, s1, alpha, dir);
    },
  }),
  varianceTwo: Object.freeze({
    params: Object.freeze(['ratio']),
    effectKey: 'varianceRatio',
    effectValue: (p) => p.ratio,
    signedEffect: (p) => p.ratio - 1,
    powerFn: (p, _two, alpha, dir) => (n) => powerFTest(n, n, p.ratio, alpha, dir),
  }),
  mean: Object.freeze({
    params: Object.freeze(['delta', 'sigma']),
    effectKey: 'cohensD',
    effectValue: (p) => p.delta / p.sigma,
    powerFn: (p, two, alpha, dir) => {
      // `delta` is a size; the direction decides its sign.
      const delta = dir === 'less' ? -p.delta : p.delta;
      return two
        ? (n) => powerTwoSampleT(n, n, delta, p.sigma, alpha, dir)
        : (n) => powerOneSampleT(n, delta, p.sigma, alpha, dir);
    },
  }),
  proportionOne: Object.freeze({
    params: Object.freeze(['p0', 'p1']),
    effectKey: 'difference',
    effectValue: (p) => difference(p.p1, p.p0),
    signedEffect: (p) => p.p1 - p.p0,
    powerFn: (p, _two, alpha, dir) => (n) => powerOneProportion(n, p.p0, p.p1, alpha, dir),
    counts: Object.freeze({
      exactPower: (n, p, alpha, dir) => exactPowerOneProportion(n, p.p0, p.p1, alpha, dir),
    }),
  }),
  proportionTwo: Object.freeze({
    params: Object.freeze(['p1', 'p2']),
    effectKey: 'difference',
    effectValue: (p) => difference(p.p1, p.p2),
    signedEffect: (p) => p.p1 - p.p2,
    powerFn: (p, _two, alpha, dir) => (n) => powerTwoProportions(n, p.p1, p.p2, alpha, dir),
    counts: Object.freeze({
      eventsPerUnit: (p) => Math.min(p.p1, 1 - p.p1, p.p2, 1 - p.p2),
    }),
  }),
  rateOne: Object.freeze({
    params: Object.freeze(['rate0', 'rate1']),
    effectKey: 'difference',
    effectValue: (p) => difference(p.rate1, p.rate0),
    signedEffect: (p) => p.rate1 - p.rate0,
    powerFn: (p, _two, alpha, dir) => (n) => powerOneRate(n, p.rate0, p.rate1, alpha, dir),
    counts: Object.freeze({
      exactPower: (n, p, alpha, dir) => exactPowerOneRate(n, p.rate0, p.rate1, alpha, dir),
    }),
  }),
  rateTwo: Object.freeze({
    params: Object.freeze(['rate1', 'rate2']),
    effectKey: 'difference',
    effectValue: (p) => difference(p.rate1, p.rate2),
    signedEffect: (p) => p.rate1 - p.rate2,
    powerFn: (p, _two, alpha, dir) => (n) => powerTwoRates(n, p.rate1, p.rate2, alpha, dir),
    counts: Object.freeze({
      eventsPerUnit: (p) => Math.min(p.rate1, p.rate2),
    }),
  }),
  paired: Object.freeze({
    params: Object.freeze(['delta', 'sigma']),
    effectKey: 'cohensDz',
    effectValue: (p) => p.delta / p.sigma,
    nMin: 2,
    unit: 'pair',
    singleType: true,
    // The one-sample t-test on the differences; as for means the direction decides the sign.
    powerFn: (p, _two, alpha, dir) => (n) => powerOneSampleT(n, dir === 'less' ? -p.delta : p.delta, p.sigma, alpha, dir),
  }),
  anova: Object.freeze({
    params: Object.freeze(['groups', 'delta', 'sigma']),
    effectKey: 'cohensF',
    effectValue: (p) => p.delta / p.sigma / Math.sqrt(2 * p.groups),
    nMin: 2,
    unit: 'group',
    perN: (p) => p.groups,
    singleType: true,
    undirected: true,
    powerFn: (p, _two, alpha) => (n) => powerOneWayAnova(n, p.groups, p.delta, p.sigma, alpha),
  }),
  factorial: Object.freeze({
    params: Object.freeze(['factors', 'fraction', 'terms', 'delta', 'sigma']),
    effectKey: 'effectRatio',
    effectValue: (p) => p.delta / p.sigma,
    nMin: 1,
    unit: 'replicate',
    perN: (p) => 2 ** (p.factors - p.fraction),
    singleType: true,
    undirected: true,
    impossible: (p) => factorialDesign(/** @type {any} */ (p)) === null,
    powerFn: (p, _two, alpha) => (n) => powerFactorial(n, /** @type {any} */ (p), p.delta, p.sigma, alpha),
  }),
});

/** Die Ids der Varianten in Schema-Reihenfolge. */
export const VARIANT_IDS = Object.freeze(/** @type {VariantId[]} */ (Object.keys(VARIANTS)));

/**
 * Variante und Verfahren im Algorithm Lab je Kategorie und Testtyp.
 * @type {Readonly<Record<Category, Record<'one'|'two', readonly [VariantId, AlgoId]>>>}
 */
const CHOICE = Object.freeze({
  variance: { one: ['varianceOne', 'chi-square-variance'], two: ['varianceTwo', 'f-test'] },
  mean: { one: ['mean', 'one-sample-t-test'], two: ['mean', 'two-sample-t-test'] },
  proportion: { one: ['proportionOne', 'one-proportion'], two: ['proportionTwo', 'two-proportion'] },
  rate: { one: ['rateOne', 'poisson-rate-one'], two: ['rateTwo', 'poisson-rate-two'] },
  paired: { one: ['paired', 'paired-t-test'], two: ['paired', 'paired-t-test'] },
  anova: { one: ['anova', 'one-way-anova'], two: ['anova', 'one-way-anova'] },
  factorial: { one: ['factorial', 'doe-planner'], two: ['factorial', 'doe-planner'] },
});

/**
 * Die Variante zu Kategorie und Testtyp.
 * @param {Category} category
 * @param {'one'|'two'} testType
 * @returns {VariantId}
 */
export function variantOf(category, testType) {
  return CHOICE[category][testType][0];
}

/**
 * Das Verfahren im Algorithm Lab zu Kategorie und Testtyp.
 * @param {Category} category
 * @param {'one'|'two'} testType
 * @returns {AlgoId}
 */
export function algoIdOf(category, testType) {
  return CHOICE[category][testType][1];
}
