/**
 * D.Mike — Process Capability: Model.
 *
 * Gespeichert werden die Eingaben (Merkmal, Grenzen, Konfidenz, Untergruppen und
 * Schätzer), der Bezug auf Mess- und ID-Spalte und eingebettete Beispieldaten.
 * Inhalt sind auch die Editor-Einstellungen der vier Diagramme. Das Ergebnis
 * und die davon abhängigen Mengen liefern die Ableitungen aus Model und
 * Arbeitsblatt.
 */
import { defineModel, command, object, text, number, boolean, oneOf, list, columnRef } from '../../../core/model.js';
import { listColumns, columnOption } from '../../../core/source-columns.js';
import { totalRowCount } from '../../../core/include-totals.js';
import histogramChart from '../../../widgets/histogram-chart/schema.js';
import probabilityPlotChart from '../../../widgets/probability-plot-chart/schema.js';
import controlChart from '../../../widgets/control-chart/schema.js';
import { analyze, columnsOf, readerOf, formatHint, formatWarning } from './analyze.js';
import { isDistribution } from './evaluate.js';
import { subgroupAllowed } from './columns.js';
import { from0, from10, from11 } from './migrations.js';

/**
 * Die Schlüsselfläche von `instance.set` auf `params`, zugleich die Form von `read().params`
 * (Grenzen und Konfidenz als Zahl oder leer). Sätze je Schlüssel unter
 * `types.Params.<schlüssel>`, dieselben am Label (Alt-Taste).
 *
 * @typedef {object} Params
 * @property {string} name  Merkmal
 * @property {number|null} lsl  untere Spezifikationsgrenze
 * @property {number|null} target  Sollwert
 * @property {number|null} usl  obere Spezifikationsgrenze
 * @property {string} unit  Einheit
 * @property {number|null} confidence  Konfidenzniveau in Prozent
 * @property {'size'|'column'} subgroupMode  Untergruppen nach Größe oder Spalte
 * @property {number} subgroupSize  Untergruppengröße, nur Modus Größe
 * @property {''|'pooled'|'rbar'|'sbar'|'averageMR'|'medianMR'|'sqrtMSSD'} withinMethod  Schätzer der Streuung innerhalb
 * @property {number} mrSpan  Spannweite der gleitenden Spannweiten
 * @property {boolean} unbiased  Korrekturfaktor anwenden
 * @property {'normal'|'lognormal'|'weibull'|'exponential'|'gamma'|'boxcox'} evaluation  Auswertung: Verteilung oder Transformation
 * @property {number|null} boxcoxLambda  λ der Box-Cox-Transformation, leer = geschätzt
 */

/**
 * Das Fähigkeitsergebnis (Engine `analyze`), wie `read().result` es liefert.
 * Alle Schlüssel sind immer da; was für eine fehlende Grenze nicht gilt, ist leer.
 *
 * @typedef {object} Result
 * @property {number} n  Zahl der Werte
 * @property {number} xbar  Mittelwert
 * @property {number} s  Gesamt-Standardabweichung (n − 1)
 * @property {number|null} sigmaWithin  Streuung innerhalb (Schätzer)
 * @property {number|null} sigmaOverall  Gesamtstreuung, gleich s
 * @property {string|null} withinMethod  verwendeter Schätzer
 * @property {number|null} withinDf  Freiheitsgrade des Schätzers
 * @property {number|null} subgroupSize  feste Untergruppengröße, `null` im Modus Spalte
 * @property {number} xmin  kleinster Wert
 * @property {number} xmax  größter Wert
 * @property {number|null} subgroupCount  Zahl der Untergruppen bzw. Werte
 * @property {number|null} nBar  mittlere Untergruppengröße
 * @property {boolean|null} unbiased  Korrekturfaktor angewandt
 * @property {number|null} mrSpan  Spannweite der gleitenden Spannweiten
 * @property {number|null} T  Toleranz OSG − USG
 * @property {number|null} mid  Toleranzmitte
 * @property {number|null} targetVal  Sollwert oder Toleranzmitte
 * @property {boolean} hasLsl  untere Grenze gesetzt
 * @property {boolean} hasUsl  obere Grenze gesetzt
 * @property {boolean} twoSided  beide Grenzen gesetzt
 * @property {number|null} lsl  untere Grenze
 * @property {number|null} usl  obere Grenze
 * @property {number|null} Cp  potenzielle Fähigkeit
 * @property {number|null} CPU  Fähigkeit zur oberen Grenze
 * @property {number|null} CPL  Fähigkeit zur unteren Grenze
 * @property {number|null} Cpk  tatsächliche Fähigkeit
 * @property {number|null} Pp  potenzielle Gesamtleistung
 * @property {number|null} PPU  Gesamtleistung zur oberen Grenze
 * @property {number|null} PPL  Gesamtleistung zur unteren Grenze
 * @property {number|null} Ppk  tatsächliche Gesamtleistung
 * @property {Array<number|null>|null} CpCI  Konfidenzintervall Cp
 * @property {Array<number|null>|null} CpkCI  Konfidenzintervall Cpk
 * @property {Array<number|null>|null} PpCI  Konfidenzintervall Pp
 * @property {Array<number|null>|null} PpkCI  Konfidenzintervall Ppk
 * @property {number} confidence  Konfidenzniveau als Anteil
 * @property {number|null} ppmAboveUsl  erwartete PPM über OSG, gesamt
 * @property {number|null} ppmBelowLsl  erwartete PPM unter USG, gesamt
 * @property {number|null} ppmTotal  erwartete PPM gesamt
 * @property {number|null} ppmWithinBelowLsl  erwartete PPM unter USG, innerhalb
 * @property {number|null} ppmWithinAboveUsl  erwartete PPM über OSG, innerhalb
 * @property {number|null} ppmWithinTotal  erwartete PPM innerhalb
 * @property {number|null} ppmObservedBelowLsl  beobachtete PPM unter USG
 * @property {number|null} ppmObservedAboveUsl  beobachtete PPM über OSG
 * @property {number|null} ppmObservedTotal  beobachtete PPM gesamt
 * @property {number|null} zBenchWithin  Z.bench innerhalb
 * @property {number|null} zBenchOverall  Z.bench gesamt
 * @property {number|null} sigmaLevel  Sigma-Niveau
 * @property {number|null} sigmaLevelShifted  Sigma-Niveau mit 1,5-Verschiebung
 * @property {'pass'|'warn'|'fail'|null} cpkStatus  Urteil zu Cpk
 * @property {'pass'|'warn'|'fail'|null} cpStatus  Urteil zu Cp
 * @property {'pass'|'warn'|'fail'} overall  Gesamturteil
 * @property {'normal'|'lognormal'|'weibull'|'exponential'|'gamma'|'boxcox'} evaluation  verwendete Auswertung
 * @property {'cpk'|'ppk'} basis  Kennzahl hinter dem Gesamturteil
 * @property {boolean} lslNatural  untere Grenze ist natürlich und wird nicht bewertet
 * @property {Quantiles|null} quantiles  Quantile der Verteilung
 * @property {Object<string, number>|null} fitParams  geschätzte Parameter der Verteilung
 * @property {Transformed|null} transformed  Werte der Box-Cox-Skala
 */

/**
 * Quantile der angepassten Verteilung.
 *
 * @typedef {object} Quantiles
 * @property {number} low  0,135-%-Quantil
 * @property {number} median  Median
 * @property {number} high  99,865-%-Quantil
 */

/**
 * Lage, Streuung und Grenzen auf der Box-Cox-Skala, ohne Einheit.
 *
 * @typedef {object} Transformed
 * @property {number} lambda  verwendetes λ
 * @property {number} xbar  Mittelwert
 * @property {number} s  Gesamt-Standardabweichung
 * @property {number} sigmaWithin  Streuung innerhalb
 * @property {number|null} lsl  untere Grenze
 * @property {number|null} usl  obere Grenze
 */

/**
 * Die Prüfung der Verteilungsannahme.
 *
 * @typedef {object} Check
 * @property {'anderson-darling'|'kolmogorov-smirnov'} test  Test
 * @property {number|null} statistic  Teststatistik
 * @property {number|null} p  p-Wert
 * @property {'ok'|'violated'|'notTestable'} status  Urteil
 */

/**
 * Punkte außerhalb der Eingriffsgrenzen auf den Regelkarten mit dem σ innerhalb von Cpk.
 *
 * @typedef {object} Stability
 * @property {'stable'|'signals'|'notTestable'} status  Urteil
 * @property {'i-mr'|'xbar-r'|'xbar-s'|null} chartType  Kartentyp, `null` über 25 Werten je Untergruppe
 * @property {number[]} signals  Punkte der oberen Karte außerhalb, ab 0
 * @property {number[]} signalsDispersion  Punkte der unteren Karte außerhalb, ab 0
 */

/**
 * Die Analyse zum Stand von Model und Arbeitsblatt (`analyze`).
 *
 * @typedef {object} Analysis
 * @property {Result|null} result  das Fähigkeitsergebnis, `null` solange die Eingaben nicht reichen
 * @property {string[]} methods  die für die Daten wählbaren Schätzer
 * @property {string} method  der verwendete Schätzer
 * @property {string|null} hint  Grund für ein fehlendes Ergebnis oder Hinweis zu Schätzer und Konfidenz als Text in der aktiven Sprache, `null` ohne
 * @property {string|null} warning  Warnung, dass die Annahme der Auswertung nicht passt, mit Vorschlag, `null` ohne
 * @property {Check|null} check  Prüfung der Verteilungsannahme, `null` ohne Ergebnis
 * @property {Stability|null} stability  Stabilität nach den Regelkarten, `null` ohne Ergebnis
 * @property {'lognormal'|'weibull'|'exponential'|'gamma'|'boxcox'|'tryBoxcox'|'notPositive'|'limits'|'none'|null} suggestion  Vorschlag bei nicht normalverteilten Daten
 * @property {number|null} lambda  verwendetes λ, nur Box-Cox
 * @property {boolean} empty  weder Messspalte noch Beispieldaten gesetzt
 */

/**
 * Je Slot die wählbaren Spalten.
 *
 * @typedef {object} PickableColumns
 * @property {{ key: string, name: string }[]} value  Messspalten (numerisch)
 * @property {{ key: string, name: string }[]} subgroup  ID-Spalten: Blatt der Messspalte ohne diese
 */

/** Die Parameter in der Reihenfolge der Oberfläche. @type {(keyof Params)[]} */
const PARAM_KEYS = ['name', 'lsl', 'target', 'usl', 'unit', 'evaluation', 'boxcoxLambda', 'confidence',
  'subgroupMode', 'subgroupSize', 'withinMethod', 'mrSpan', 'unbiased'];

/** Diese Parameter wirken mit einer anderen Verteilung nicht. @type {(keyof Params)[]} */
const NORMAL_THEORY_KEYS = ['confidence', 'subgroupMode', 'subgroupSize', 'withinMethod', 'mrSpan', 'unbiased'];

/** Die Untergruppen-Arten. */
const SUBGROUP_MODES = ['size', 'column'];

/** Schätzer, deren Korrekturfaktor schaltbar ist. */
const UNBIASED_METHODS = ['pooled', 'sbar', 'sqrtMSSD'];

export const State = defineModel({
  version: '1.2',
  migrations: { '0→1.0': from0, '1.0→1.1': from10, '1.1→1.2': from11 },
  fields: {
    params: object({
      name: text(),
      unit: text({ default: 'mm' }),
      lsl: number({ nullable: true }),
      target: number({ nullable: true }),
      usl: number({ nullable: true }),
      confidence: number({ exclusiveMin: 0, nullable: true, default: (c) => c.confidenceLevel }),
      subgroupMode: oneOf(SUBGROUP_MODES, { default: 'size' }),
      subgroupSize: number({ integer: true, min: 1, default: 1 }),
      withinMethod: oneOf(['', 'pooled', 'rbar', 'sbar', 'averageMR', 'medianMR', 'sqrtMSSD'], { default: '' }),
      unbiased: boolean({ default: true }),
      mrSpan: number({ integer: true, min: 2, max: 100, default: 2 }),
      // Added in 2.12.0: `fill` keeps API calls valid that write `params` without them.
      evaluation: oneOf(['normal', 'lognormal', 'weibull', 'exponential', 'gamma', 'boxcox'], { default: 'normal', fill: true }),
      boxcoxLambda: number({ nullable: true, default: null, min: -5, max: 5, fill: true }),
    }, { keysOf: 'Params' }),
    columnRef: columnRef({ types: ['numeric'] }),
    subgroupColumnRef: columnRef(),
    /** Total rows of a linked table count as well; off for a new analysis, on for one stored before the field existed. */
    includeTotals: boolean({ default: false }),
    embeddedValues: list(number(), { nullable: true }),
    embeddedLabel: text(),
    histogramChart: histogramChart.edits({ label: 'histogramName' }),
    probabilityPlot: probabilityPlotChart.edits({ label: 'probTitle' }),
    locationChart: controlChart.edits({ label: 'locationName' }),
    dispersionChart: controlChart.edits({ label: 'dispersionName' }),
  },
  invariants: {
    embeddedOrColumn: {
      fields: ['embeddedValues', 'columnRef'],
      test(m) { return !(m.embeddedValues && m.columnRef); },
    },
  },
  derived: {
    /**
     * How many total rows of linked tables the chosen columns hold; the
     * analysis leaves them out unless `includeTotals` is set.
     *
     * @param {import('../../../core/source-reader.js').Source} src
     * @this {import('./model.types.js').StateModel}
     * @returns {number}
     */
    totalRows(src) { return totalRowCount(src, columnsOf(this)); },
    /**
     * Die Fähigkeitsanalyse: Ergebnis, wählbare Schätzer, Hinweis.
     *
     * @param {import('../../../core/source-reader.js').Source} src Leser des Arbeitsblatts
     * @param {any} _d
     * @param {(key: string, params?: object) => string} t Übersetzer des Moduls
     * @this {import('./model.types.js').StateModel}
     * @returns {Analysis}
     */
    analysis(src, _d, t) {
      const a = analyze(this, readerOf(this, src));
      return { ...a, hint: formatHint(a.hint, t) || null, warning: formatWarning(a, this.params.evaluation, t) };
    },
    /**
     * Die Schlüssel, die `instance.set` auf `params` im aktuellen Stand annimmt.
     *
     * @param {import('../../../core/source-reader.js').Source} _src
     * @param {{ analysis: Analysis, subgroupModeValues: string[] }} d
     * @this {import('./model.types.js').StateModel}
     * @returns {(keyof Params)[]}
     */
    activeParams(_src, d) {
      const method = d.analysis.method;
      const sizeMode = this.embeddedValues || this.params.subgroupMode === 'size';
      const distribution = isDistribution(this.params.evaluation);
      return PARAM_KEYS.filter((key) => {
        if (distribution && NORMAL_THEORY_KEYS.includes(key)) return false;
        if (key === 'boxcoxLambda') return this.params.evaluation === 'boxcox';
        if (key === 'subgroupSize') return sizeMode;
        if (key === 'mrSpan') return method === 'averageMR' || method === 'medianMR';
        if (key === 'unbiased') return UNBIASED_METHODS.includes(method);
        return true;
      });
    },
    /**
     * Die Werte von `subgroupMode`: Spalte nur ohne Beispieldaten.
     *
     * @this {import('./model.types.js').StateModel}
     * @returns {string[]}
     */
    subgroupModeValues() {
      return SUBGROUP_MODES.filter((m) => m !== 'column' || !this.embeddedValues);
    },
    /**
     * Die Werte von `withinMethod`: leer (Vorgabe der Daten) und die passenden Schätzer.
     *
     * @param {import('../../../core/source-reader.js').Source} _src
     * @param {{ analysis: Analysis }} d
     * @returns {string[]}
     */
    withinMethodOptions(_src, d) {
      return ['', ...d.analysis.methods];
    },
    /**
     * Die Spalten-Slots (`columnRef`, `subgroupColumnRef`), die `instance.set` im aktuellen Stand annimmt.
     *
     * @this {import('./model.types.js').StateModel}
     * @returns {('value'|'subgroup')[]}
     */
    activeColumnSlots() {
      const columnMode = !this.embeddedValues && this.params.subgroupMode === 'column'
        && !isDistribution(this.params.evaluation);
      return columnMode ? ['value', 'subgroup'] : ['value'];
    },
    /**
     * Je Slot die wählbaren Spalten; die ID-Spalte liegt auf dem Blatt der
     * Messspalte und ist nicht diese.
     *
     * @param {import('../../../core/source-reader.js').Source} src Leser des Arbeitsblatts
     * @this {import('./model.types.js').StateModel}
     * @returns {PickableColumns}
     */
    pickableColumns(src) {
      return {
        value: listColumns(src, { types: ['numeric'] }).map(columnOption),
        subgroup: listColumns(src, {})
          .filter((c) => subgroupAllowed(this.columnRef, c))
          .map(columnOption),
      };
    },
  },
  commands: {
    clearEmbedded: command({
      params: {},
      run() {
        this.embeddedValues = null;
        this.embeddedLabel = '';
      },
    }),
  },
});
