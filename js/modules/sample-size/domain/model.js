/**
 * D.Mike — Stichprobenumfang: Model.
 *
 * Gespeichert werden Kategorie, Testtyp, Testrichtung, α, Ziel-Power und die
 * Effektangaben aller Varianten unter `effect` (Regel M6: es wirken nur die
 * der gewählten Kategorie und des Testtyps, siehe `activeParams`). Inhalt sind
 * auch die Editor-Einstellungen der Power-Kurve. Das Ergebnis liefert die
 * Ableitung `result`.
 */
import { defineModel, number, oneOf, object, hasChartSettings } from '../../../core/model.js';
import { roundTo } from '../../../core/number-format.js';
import scatterChart from '../../../widgets/scatter-chart/schema.js';
import { VARIANTS, variantOf } from './variants.js';
import { analyze } from './calc.js';
import { from0, from10, from11 } from './migrations.js';

/** @typedef {import('./calc.js').Result} Result */

/** Die Felder, die in jeder Variante wirken. */
const BASE_PARAMS = Object.freeze(['category', 'testType', 'direction', 'alpha', 'power']);

/** Effektangaben mit Vorbelegung; sie allein sind kein Inhalt. */
const PRESET_PARAMS = Object.freeze(['fraction', 'terms']);

/** Bereich des Signifikanzniveaus (gleich dem Literal im Schema). */
export const ALPHA_RANGE = Object.freeze({ min: 0.0001, max: 0.5 });
/** Bereich der Ziel-Power (gleich dem Literal im Schema). */
export const POWER_RANGE = Object.freeze({ min: 0.5, max: 0.9999 });

/** Persisted state of the sample size module: category, test type, direction, α, target power and the effect inputs. */
export class State extends defineModel({
  version: '1.2',
  migrations: { '0→1.0': from0, '1.0→1.1': from10, '1.1→1.2': from11 },
  fields: {
    category: oneOf(['variance', 'mean', 'proportion', 'rate', 'paired', 'anova', 'factorial'], { default: 'variance' }),
    testType: oneOf(['one', 'two'], { default: 'one' }),
    direction: oneOf(['two-sided', 'greater', 'less'], { default: 'two-sided' }),
    alpha: number({
      min: 0.0001, max: 0.5,
      // Aus dem Konfidenzniveau; auf den erlaubten Bereich geklemmt.
      default: (c) => Math.min(0.5, Math.max(0.0001, roundTo(1 - c.confidenceLevel / 100, 4))),
    }),
    power: number({
      min: 0.5, max: 0.9999,
      // Aus der Teststärke; auf den erlaubten Bereich geklemmt.
      default: (c) => Math.min(0.9999, Math.max(0.5, c.power / 100)),
    }),
    effect: object({
      varianceOne: object({
        sigma0: number({ nullable: true, exclusiveMin: 0 }),
        sigmaAlt: number({ nullable: true, exclusiveMin: 0 }),
      }),
      varianceTwo: object({
        ratio: number({ nullable: true, exclusiveMin: 0 }),
      }),
      mean: object({
        delta: number({ nullable: true, exclusiveMin: 0 }),
        sigma: number({ nullable: true, exclusiveMin: 0 }),
      }),
      // Added in 2.12.0: `fill` keeps API calls valid that write `effect` without them.
      proportionOne: object({
        p0: number({ nullable: true, exclusiveMin: 0, exclusiveMax: 1 }),
        p1: number({ nullable: true, exclusiveMin: 0, exclusiveMax: 1 }),
      }, { fill: true }),
      proportionTwo: object({
        p1: number({ nullable: true, exclusiveMin: 0, exclusiveMax: 1 }),
        p2: number({ nullable: true, exclusiveMin: 0, exclusiveMax: 1 }),
      }, { fill: true }),
      rateOne: object({
        rate0: number({ nullable: true, exclusiveMin: 0 }),
        rate1: number({ nullable: true, exclusiveMin: 0 }),
      }, { fill: true }),
      rateTwo: object({
        rate1: number({ nullable: true, exclusiveMin: 0 }),
        rate2: number({ nullable: true, exclusiveMin: 0 }),
      }, { fill: true }),
      paired: object({
        delta: number({ nullable: true, exclusiveMin: 0 }),
        sigma: number({ nullable: true, exclusiveMin: 0 }),
      }, { fill: true }),
      anova: object({
        groups: number({ nullable: true, integer: true, min: 2, max: 100 }),
        delta: number({ nullable: true, exclusiveMin: 0 }),
        sigma: number({ nullable: true, exclusiveMin: 0 }),
      }, { fill: true }),
      factorial: object({
        factors: number({ nullable: true, integer: true, min: 2, max: 15 }),
        fraction: number({ integer: true, min: 0, max: 11, default: 0 }),
        terms: oneOf(['full', 'main'], { default: 'full' }),
        delta: number({ nullable: true, exclusiveMin: 0 }),
        sigma: number({ nullable: true, exclusiveMin: 0 }),
      }, { fill: true }),
    }),
    powerCurveEdits: scatterChart.edits(),
  },
  derived: {
    /**
     * Die Felder, die im aktuellen Stand wirken: die gemeinsamen (ohne
     * Testtyp und Richtung, wo es sie nicht gibt) und die
     * Effektangaben der gewählten Variante (als Pfad unter `effect`).
     *
     * @this {import('./model.types.js').StateModel}
     * @returns {string[]}
     */
    activeParams() {
      const id = variantOf(this.category, this.testType);
      const { singleType, undirected, params } = VARIANTS[id];
      const base = BASE_PARAMS.filter((k) => !(singleType && k === 'testType') && !(undirected && k === 'direction'));
      return [...base, ...params.map((k) => `effect.${id}.${k}`)];
    },
    /**
     * Der benötigte Stichprobenumfang mit Kennzahlen; `null`, solange eine
     * Effektangabe der gewählten Variante fehlt.
     *
     * @param {unknown} _src
     * @param {unknown} _d
     * @param {(key: string) => string} t Übersetzer des Moduls
     * @this {import('./model.types.js').StateModel}
     * @returns {Result|null}
     */
    result(_src, _d, t) {
      const a = analyze(this);
      if (!a) return null;
      return {
        nRequired: a.nRequired,
        totalN: a.totalN,
        alpha: a.alpha,
        power: a.power,
        effectLabel: t(a.effectKey),
        effectValue: a.effectValue,
        algoId: a.algoId,
        exactPower: a.exactPower,
        fewEvents: a.fewEvents,
      };
    },
  },
}) {
  /**
   * Inhalt hat die Instanz, sobald eine Effektangabe oder eine Diagramm-Einstellung steht; Kategorie,
   * Testtyp, Richtung, α und Power allein zählen nicht.
   * @returns {boolean}
   */
  hasContent() {
    return Object.values(this.effect).some((g) => Object.entries(g).some(([k, v]) => v !== null && !PRESET_PARAMS.includes(k))) || hasChartSettings(this);
  }
}
