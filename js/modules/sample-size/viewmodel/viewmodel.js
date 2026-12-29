/**
 * D.Mike — Stichprobenumfang: Viewmodel.
 *
 * Eingaben, Prüfungen und die Rechnung liegen im Model (domain/); die
 * API entsteht aus dessen Schema. Hier bleiben Beschriftungen,
 * Sichtbarkeit der Effektangaben je Variante, Kennzahlen, Satz und die
 * Konfiguration der Power-Kurve.
 */
import { createModule } from '../../../core/template-module.js';
import descriptor from '../module.js';
import { State } from '../domain/model.js';
import { analyze } from '../domain/calc.js';
import { factorialDesign } from '../../../engines/design-power-engine.js';
import { formatNumber } from '../../../core/number-format.js';
import { kpiOf, powerChartOf, summaryStrong, summaryText } from './present.js';

/** @typedef {import('../domain/calc.js').Analysis} Analysis */

/** Größter Teilplan 1/2^p im Schema. */
const FRACTION_MAX = 11;

/** Die Testrichtungen mit ihrem Zeichen. */
const DIRECTIONS = Object.freeze([
  ['two-sided', '≠', 'twoSided'],
  ['greater', '>', 'greater'],
  ['less', '<', 'less'],
]);

export default createModule({
  descriptor,
  Model: State,
  history: true,
  /** @type {import('../../../core/template-module.js').ViewFn<import('../domain/model.types.js').StateModel, {}>} */
  view(ctx) {
    /** Darstellung je Rechnung und Sprache, einmal gebaut. */
    const shown = new WeakMap();
    /**
     * Ein Darstellungsteil zur Rechnung, gemerkt je Rechnung und Sprache.
     * @param {Analysis} a @param {string} key @param {(lang: string) => any} build
     */
    const cached = (a, key, build) => {
      const lang = ctx.i18n.getLanguage();
      let hit = shown.get(a);
      if (!hit || hit.lang !== lang) { hit = { lang }; shown.set(a, hit); }
      if (!(key in hit)) hit[key] = build(lang);
      return hit[key];
    };
    return {
      /** Die Rechnung zum Stand; `null` ohne vollständige Effektangaben. */
      get analysis() { return analyze(this.model); },
      /** Es gibt ein Ergebnis. */
      get hasResult() { return this.analysis !== null; },
      /** Der Gesamtumfang ist mehr als n: mehrere Gruppen oder ein faktorieller Plan (Kachel Gesamt-n). */
      get hasTotal() { return (this.analysis?.perN ?? 1) > 1; },
      /** Die Kachel „Exakte Power“ gilt: eine Stichprobe, Anteil oder Rate, n gefunden. */
      get hasExactPower() { return typeof this.analysis?.exactPower === 'number'; },
      /** Zu wenige erwartete Ereignisse je Gruppe (Hinweis). */
      get fewEvents() { return this.analysis?.fewEvents === true; },
      /**
       * Gilt die Effektangabe im aktuellen Stand?
       * @param {string} path z. B. `effect.mean.delta` @returns {boolean}
       */
      shows(path) { return this.activeParams.includes(path); },
      /**
       * Klasse des aktiven Kategorie-Knopfs.
       * @param {string} cat @returns {string}
       */
      catActiveClass(cat) { return this.model.category === cat ? 'btn--active' : ''; },
      /**
       * Klasse des aktiven Testtyp-Knopfs.
       * @param {string} type @returns {string}
       */
      typeActiveClass(type) { return this.model.testType === type ? 'btn--active' : ''; },

      /** „σ² Varianzen“; symbol and name on two lines, so all buttons look alike. */
      get catVarianceLabel() { return `σ²\n${this.t('catVariance')}`; },
      /** „μ Mittelwerte“. */
      get catMeanLabel() { return `μ\n${this.t('catMean')}`; },
      /** „p Anteile“. */
      get catProportionLabel() { return `p\n${this.t('catProportion')}`; },
      /** „λ Raten“. */
      get catRateLabel() { return `λ\n${this.t('catRate')}`; },
      /** „d Gepaart“. */
      get catPairedLabel() { return `d\n${this.t('catPaired')}`; },
      /** „F ANOVA“. */
      get catAnovaLabel() { return `F\n${this.t('catAnova')}`; },
      /** „2ᵏ Faktorplan“. */
      get catFactorialLabel() { return `2ᵏ\n${this.t('catFactorial')}`; },
      /** „Mittlere Differenz (Δ)“. */
      get pairedDifferenceLabel() { return `${this.t('pairedDifference')} (Δ)`; },
      /** „Std. der Differenzen (σ)“. */
      get pairedStdLabel() { return `${this.t('pairedStd')} (σ)`; },
      /** „Zahl der Gruppen (k)“. */
      get groupsLabel() { return `${this.t('groups')} (k)`; },
      /** „Größte Differenz (Δ)“. */
      get maxDifferenceLabel() { return `${this.t('maxDifference')} (Δ)`; },
      /** „Faktoren (k)“. */
      get factorsLabel() { return `${this.t('factors')} (k)`; },
      /** „Effekt (Δ)“. */
      get factorEffectLabel() { return `${this.t('factorEffect')} (Δ)`; },
      /**
       * Die Teilpläne, die für die Faktoren genug Versuche haben; ein gespeicherter,
       * der nicht mehr passt, bleibt sichtbar.
       */
      get fractionOptions() {
        const { factors, fraction } = this.model.effect.factorial;
        const out = [];
        for (let p = 0; p <= FRACTION_MAX; p++) {
          const usable = p === 0 || (factors !== null && factorialDesign({ factors, fraction: p, terms: 'main' }) !== null);
          if (!usable && p !== fraction) continue;
          const name = p === 0 ? this.t('fullDesign') : `1/${2 ** p}`;
          const runs = factors === null || factors < p ? '' : ` (${this.t('runs', { n: formatNumber(2 ** (factors - p), ctx.i18n.getLanguage()) })})`;
          out.push({ value: String(p), label: `${name}${runs}`, selected: p === fraction });
        }
        return out;
      },
      /** Die Modellumfänge für die Auswahl. */
      get termsOptions() {
        return ['full', 'main'].map((value) => ({
          value, label: this.t(value === 'full' ? 'termsFull' : 'termsMain'), selected: value === this.model.effect.factorial.terms,
        }));
      },
      /** „Soll-Standardabw. (σ₀)“. */
      get hypothesizedStdLabel() { return `${this.t('hypothesizedStd')} (σ₀)`; },
      /** „Erw. Standardabw. (σ₁)“. */
      get expectedStdLabel() { return `${this.t('expectedStd')} (σ₁)`; },
      /** „Varianzverhältnis (σ²₁ / σ²₂)“. */
      get varianceRatioLabel() { return `${this.t('varianceRatio')} (σ²₁ / σ²₂)`; },
      /** „Differenz (Δ)“. */
      get meanDifferenceLabel() { return `${this.t('meanDifference')} (Δ)`; },
      /** „Standardabw. (σ)“. */
      get stdDevLabel() { return `${this.t('stdDev')} (σ)`; },
      /** „Soll-Anteil (p₀)“. */
      get hypothesizedProportionLabel() { return `${this.t('hypothesizedProportion')} (p₀)`; },
      /** „Erw. Anteil (p₁)“. */
      get expectedProportionLabel() { return `${this.t('expectedProportion')} (p₁)`; },
      /** „Anteil 1 (p₁)“. */
      get proportion1Label() { return `${this.t('proportion1')} (p₁)`; },
      /** „Anteil 2 (p₂)“. */
      get proportion2Label() { return `${this.t('proportion2')} (p₂)`; },
      /** „Soll-Rate (λ₀)“. */
      get hypothesizedRateLabel() { return `${this.t('hypothesizedRate')} (λ₀)`; },
      /** „Erw. Rate (λ₁)“. */
      get expectedRateLabel() { return `${this.t('expectedRate')} (λ₁)`; },
      /** „Rate 1 (λ₁)“. */
      get rate1Label() { return `${this.t('rate1')} (λ₁)`; },
      /** „Rate 2 (λ₂)“. */
      get rate2Label() { return `${this.t('rate2')} (λ₂)`; },
      /** „Ziel-Power (1 − β)“. */
      get targetPowerLabel() { return `${this.t('targetPower')} (1 − β)`; },
      /** Die Testrichtungen für die Auswahl. */
      get directionOptions() {
        return DIRECTIONS.map(([value, sign, key]) => ({
          value, label: `${sign} ${this.t(key)}`, selected: value === this.model.direction,
        }));
      },

      /** Kopfzeile des Ergebnissatzes. */
      get summaryStrong() {
        const a = this.analysis;
        return a ? cached(a, 'strong', (lang) => summaryStrong(a, this.t, lang)) : '';
      },
      /** Erklärender Satz zum Ergebnis. */
      get summaryText() {
        const a = this.analysis;
        return a ? cached(a, 'text', (lang) => summaryText(a, this.t, lang)) : '';
      },
      /** Werte und Beschriftungen der Kennzahlzellen; `null` ohne Ergebnis. */
      get kpi() {
        const a = this.analysis;
        return a ? cached(a, 'kpi', (lang) => kpiOf(a, this.t, lang)) : null;
      },
      /** Das Verfahren für den Link ins Algorithm Lab. */
      get algoId() { return this.analysis?.algoId ?? null; },
      /** Konfiguration der Power-Kurve; `null` ohne Ergebnis. */
      get powerChart() {
        const a = this.analysis;
        return a ? cached(a, 'chart', (lang) => powerChartOf(a, this.t, lang)) : null;
      },
    };
  },
});
