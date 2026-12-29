/**
 * D.Mike — Prozessfähigkeit: Viewmodel.
 *
 * Die Analyse ist die Ableitung `analysis` des Models; `computed values`
 * liefert die Werte für das Histogramm über `ctx.source`. Die Getter bereiten
 * Kennzahlen, Tabellen und Formeln auf, `chart` ist die Konfiguration des
 * Diagramm-Widgets.
 */
import { createModule } from '../../../core/template-module.js';
import { setFields } from '../../../core/model.js';
import { columnOptions } from '../../../core/source-columns.js';
import { formatNumber, roundTo } from '../../../core/number-format.js';
import { linkable } from '../../../core/table-link/linkable.js';
import { SUBGROUP_METHODS } from '../../../engines/sigma-within-engine.js';
import { capabilityVerdict } from '../../../engines/process-capability-engine.js';
import descriptor from '../module.js';
import { State } from '../domain/model.js';
import { chartsOf, inputValues, readerOf, specRefLines } from '../domain/analyze.js';
import { DISTRIBUTIONS, MIN_CHECK, isDistribution } from '../domain/evaluate.js';
import { densityCurve, probabilityValues } from '../domain/charts.js';
import { subgroupAllowed } from '../domain/columns.js';
import { fmt as fmtIn, fmtZ as fmtZIn, fmtFraction as fmtFractionIn, fmtDec as fmtDecIn, fmtLambda as fmtLambdaIn } from '../domain/format.js';
import { evaluationCells, ppmTable, statsTable, indicesTable } from '../domain/tables.js';
import { getChartType } from '../../../engines/control-chart-engine.js';
import { fromExample } from '../io/example.js';

/** Präfix der Kontexthilfe-Sätze an Kennzahlen und Tabellenspalten. */
const HELP = 'modules.process-capability.types.';

/** Urteil → Textschlüssel der Statuszeile. */
const STATUS_KEY = { pass: 'statusPass', fail: 'statusFail', warn: 'statusWarn' };
/** Urteil → Textschlüssel der Kachel. */
const BADGE_KEY = { pass: 'capable', fail: 'notCapable', warn: 'condCapable' };
/** Urteil → Klasse der Kennzahl. */
const KPI_CLASS = { pass: 'dmike-kpi--good', warn: 'dmike-kpi--warn', fail: 'dmike-kpi--bad' };

/** Spalte der Kenngrößentabelle → Hilfetext, für die Spalten der Auswertungen. @type {Record<string, string>} */
const CELL_HELP = {
  quantileLow: 'Quantiles.low', quantileMedian: 'Quantiles.median', quantileHigh: 'Quantiles.high',
  boxcoxLambda: 'Transformed.lambda', meanTransformed: 'Transformed.xbar', sigmaWithinTransformed: 'Transformed.sigmaWithin',
  sTransformed: 'Transformed.s', lslTransformed: 'Transformed.lsl', uslTransformed: 'Transformed.usl',
};

/** So many points per chart are named in the stability line. */
const MAX_NAMED = 10;

/** Limits of a control chart, in the order of the widget. */
const LIMIT_KEYS = /** @type {const} */ (['cl', 'ucl', 'lcl', 'sigma']);

/** @param {{ instanceId: string, sheetId?: string, columnId: string }|null} ref @returns {string} */
const keyOf = (ref) => (ref ? `${ref.instanceId}|${ref.sheetId ?? ''}|${ref.columnId}` : '');

/**
 * @typedef {{ key: string, help: string, mod?: string, label: string, value: string, sub: string, subHelp: string }} Kpi
 *   `subHelp`: help key of the sub line — the confidence interval's sentence where the line shows one,
 *   else '' (verdict, formula and the PPM/Z.bench parts are named by the card's sentence; rule R6).
 * @typedef {{ label: string, help: string, value: string }} StatCol
 * @typedef {{ key: string, label: string, below: string, above: string, total: string }} PpmRow
 */

export default createModule({
  descriptor,
  Model: State,
  history: true,
  fromExample,
  /** @type {import('../../../core/template-module.js').ViewFn<import('../domain/model.types.js').StateModel, {}>} */
  view(ctx) {
    /** @param {number} v @returns {string} Grenzwert der Bewertung in der Sprache der App */
    const limitText = (v) => formatNumber(v, ctx.i18n.getLanguage(), { decimals: 2 });
    /** @param {number} v @param {number} [d] @returns {string} feste Stellen in der Sprache der App */
    const fmt = (v, d) => fmtIn(v, d, ctx.i18n.getLanguage());
    /** @param {number} v @param {number} [d] @returns {string} Z-Wert in der Sprache der App */
    const fmtZ = (v, d) => fmtZIn(v, d, ctx.i18n.getLanguage());
    /** @param {number} p @returns {string} Anteil für die Z.bench-Zeile in der Sprache der App */
    const fmtFraction = (p) => fmtFractionIn(p, ctx.i18n.getLanguage());
    /** @param {number} v @returns {string} n̄ und ν mit höchstens zwei Nachkommastellen */
    const fmtDec = (v) => fmtDecIn(v, ctx.i18n.getLanguage());
    /** @param {number} v @returns {string} λ ohne Rundung in der Sprache der App */
    const fmtLambda = (v) => fmtLambdaIn(v, ctx.i18n.getLanguage());
    /**
     * Z.bench gesamt; ∞, wenn der Ausschuss 0 ist und selbst sein Logarithmus den Zahlenbereich verlässt.
     * @param {{ zBenchOverall: number|null, ppmTotal: number|null }} r @returns {number}
     */
    const zOverall = (r) => r.zBenchOverall ?? (r.ppmTotal === 0 ? Infinity : NaN);
    return {
      /** Lebenszyklus: eine andere Messspalte verwirft eine ID-Spalte, die nicht mehr passt. */
      init() {
        // Geleert wird nur, wenn sich Messspalte oder Modus ändern, die ID-Spalte aber nicht.
        // Ändert sich auch sie (Rückgängig, Wiederholen, Laden eines Stands), bleibt alles.
        // Das Leeren gehört zum Schritt der Änderung an der Messspalte: es läuft eine
        // Mikroaufgabe später, `amend` faltet es in den Schritt.
        this.$watch(
          () => [keyOf(this.model.columnRef), keyOf(this.model.subgroupColumnRef), this.model.params.subgroupMode],
          (now, before) => {
            if ((now[0] === before[0] && now[2] === before[2]) || now[1] !== before[1]) return;
            const stale = () => this.model.params.subgroupMode === 'column' && this.model.subgroupColumnRef
              && !subgroupAllowed(this.model.columnRef, this.model.subgroupColumnRef);
            if (!stale()) return;
            queueMicrotask(() => {
              if (!stale()) return;
              ctx.history?.amend(() => setFields(this.model, { subgroupColumnRef: null }));
            });
          },
        );
        // Netz und Regelkarten hängen nicht an den Grenzen: ohne eigenen Stand zeichnete
        // jede neue Grenze alle Punkte neu (spürbar ab einigen tausend Werten).
        const showProbability = () => { this.probChart = this.probabilityConfig(); };
        this.$watch(() => JSON.stringify(this.probabilityConfig()), showProbability);
        showProbability();
        const showControl = () => { this.controlCharts = this.controlChartsConfig(); };
        this.$watch(() => JSON.stringify(this.controlChartsConfig()), showControl);
        showControl();
      },
      /** Konfiguration des Wahrscheinlichkeitsnetzes, neu nur bei geändertem Inhalt; `null` ohne Ergebnis. @type {any} */
      probChart: null,
      /** Titel und Konfiguration der beiden Regelkarten, gehalten wie `probChart`; `null` ohne Karten. @type {any} */
      controlCharts: null,
      computed: {
        /** Die Werte, mit denen die Analyse rechnet: Beispieldaten, sonst die Messspalte. */
        values() {
          return inputValues(this.model, readerOf(this.model, ctx.source));
        },
      },

      /** Das Ergebnis der Analyse oder `null`. */
      get result() {
        const a = this.analysis;
        return a && typeof a === 'object' && 'result' in a ? a.result : null;
      },
      /** Die für die Daten wählbaren Schätzer. */
      get methodKeys() { return this.analysis?.methods ?? []; },
      /** Der verwendete Schätzer. */
      get activeMethod() { return this.analysis?.method ?? ''; },
      /** Die Optionen der Schätzerwahl; gewählt ist der verwendete. */
      get methodOptions() {
        const active = this.activeMethod;
        return this.methodKeys.map((key) => ({ value: key, label: this.methodName(key), selected: key === active }));
      },
      /** Grund für ein fehlendes Ergebnis oder Hinweis zu Schätzer und Konfidenz, übersetzt; leer ohne. */
      get withinHint() { return this.analysis?.hint ?? ''; },

      /** Gibt es ein Arbeitsblatt im Projekt? */
      get hasWorksheet() { return ctx.source.list().some((i) => i.moduleId === 'worksheet'); },
      /** Gibt es eine numerische Spalte? */
      get hasNumericColumns() { return columnOptions(ctx.source, { types: ['numeric'] }).length > 0; },
      /** Leerzustand „kein Arbeitsblatt“. */
      get showNoWorksheet() { return !this.model.embeddedValues && !this.hasWorksheet; },
      /** Leerzustand „keine numerischen Spalten“. */
      get showNoNumericColumns() { return !this.model.embeddedValues && this.hasWorksheet && !this.hasNumericColumns; },
      /** Die ID-Spalte darf die Messspalte nicht sein. */
      get excludeForSubgroup() { return this.model.columnRef ? [this.model.columnRef] : []; },
      /** Beschriftung der Beispieldaten mit ihrem Umfang. */
      get embeddedText() {
        const n = this.model.embeddedValues?.length ?? 0;
        return `${this.model.embeddedLabel || this.t('exampleData')} (n=${n})`;
      },
      /** Titel des Knopfs, der die Beispieldaten verwirft. */
      get removeTitle() { return this.t('common.remove'); },

      /** Die Untergruppen-Arten; „aus Spalte“ ist bei Beispieldaten gesperrt. */
      get subgroupModeOptions() {
        const allowed = this.subgroupModeValues ?? [];
        return ['size', 'column'].map((value) => ({
          value,
          ref: `inp-subgroup-mode-${value}`,
          label: this.t(value === 'size' ? 'subgroupModeSize' : 'subgroupModeColumn'),
          disabled: !allowed.includes(value),
        }));
      },
      /** Gilt die feste Untergruppengröße? */
      get showSubgroupSize() { return !!this.activeParams?.includes('subgroupSize'); },
      /** Gilt die ID-Spalte? */
      get showSubgroupColumn() { return !this.model.embeddedValues && this.showNormalTheory && this.model.params.subgroupMode === 'column'; },
      /** Hinweis unter der Untergruppengröße. */
      get subgroupSizeHint() { return this.t(this.model.embeddedValues ? 'subgroupEmbeddedHint' : 'subgroupHint'); },
      /** Gilt die Spannweite der gleitenden Spannweiten? */
      get showMrSpan() { return !!this.activeParams?.includes('mrSpan'); },
      /** Gilt der Korrekturfaktor? */
      get showUnbiased() { return !!this.activeParams?.includes('unbiased'); },

      /** Die Auswertungen in ihren zwei Gruppen; gewählt ist die des Models. */
      get evaluationGroups() {
        const option = (/** @type {string} */ value) => ({
          value, label: this.t(`evaluationNames.${value}`), selected: value === this.model.params.evaluation,
        });
        return [
          { key: 'distributions', label: this.t('evaluationGroupDistributions'), options: ['normal', ...DISTRIBUTIONS].map(option) },
          { key: 'transformation', label: this.t('evaluationGroupTransformation'), options: [option('boxcox')] },
        ];
      },
      /** Gilt Box-Cox und damit λ? */
      get showLambda() { return !!this.activeParams?.includes('boxcoxLambda'); },
      /** Das geschätzte λ neben dem leeren Feld. */
      get lambdaHint() {
        const lambda = this.analysis?.lambda;
        return lambda == null || this.model.params.boxcoxLambda !== null ? '' : this.t('lambdaEstimated', { value: fmtLambda(lambda) });
      },
      /** Gelten Schätzer, Untergruppen und Konfidenz? Nicht mit einer anderen Verteilung. */
      get showNormalTheory() { return !isDistribution(this.model.params.evaluation); },
      /** Name der Auswertung im Ergebnis. */
      get evaluationName() { return this.t(`evaluationNames.${this.result?.evaluation ?? 'normal'}`); },

      /** Ergebnis der Prüfung, z. B. „Prüfung auf Normalverteilung (Anderson-Darling): A² = 0,3; p = 0,6“. */
      get fitCheck() {
        const c = this.analysis?.check;
        const r = this.result;
        if (!c || !r) return '';
        const ks = c.test === 'kolmogorov-smirnov';
        const name = ks ? this.t('checkDistribution', { name: this.evaluationName }) : this.t(r.transformed ? 'checkBoxcox' : 'checkNormal');
        if (c.status === 'notTestable') return `${name}: ${this.t(!ks && r.n < MIN_CHECK ? 'checkTooFew' : 'checkNotTestable')}`;
        const p = /** @type {number} */ (c.p);
        return `${name}: ${ks ? 'D' : 'A²'} = ${fmt(c.statistic ?? NaN)}; p ${p < 0.0001 ? `< ${fmt(0.0001)}` : `= ${fmt(p)}`}`;
      },
      /** Warnung, dass die Annahme nicht passt, mit Vorschlag; leer ohne. */
      get fitWarning() { return this.analysis?.warning ?? ''; },

      /** Urteil der Regelkarten mit den Punkten außerhalb (ab 1 gezählt), z. B. „… Einzelwerte 7, 12“. */
      get stabilityText() {
        const s = this.analysis?.stability;
        if (!s) return '';
        if (!s.chartType) return this.t('stabilityTooLarge');
        if (s.status === 'notTestable') return this.t('stabilitySingleGroup');
        if (s.status === 'stable') return this.t('stabilityOk');
        const ids = /** @type {any} */ (getChartType(s.chartType)).subcharts.map((/** @type {{ id: string }} */ c) => c.id);
        const points = [s.signals, s.signalsDispersion].map((list, k) => {
          if (!list.length) return '';
          const named = list.slice(0, MAX_NAMED).map((/** @type {number} */ i) => i + 1).join(', ');
          return `${this.t(`controlChartPoints.${ids[k]}`)} ${named}${list.length > MAX_NAMED ? ', …' : ''}`;
        });
        return this.t('stabilitySignals', { points: points.filter(Boolean).join('; ') });
      },
      /** Hervorhebung der Zeile, wenn Punkte außerhalb liegen. */
      get stabilityClass() { return this.analysis?.stability?.status === 'signals' ? 'field-hint--warn' : ''; },

      /** Klasse der Statuszeile nach dem Gesamturteil. */
      get statusBarClass() { return this.result ? `pc__status-bar--${this.result.overall}` : ''; },
      /** Text der Statuszeile. */
      get statusLabel() { return this.result ? this.t(STATUS_KEY[this.result.overall] || 'statusWarn') : ''; },
      /** Merkmal der Statuszeile. */
      get featureName() { return this.model.params.name || '–'; },
      /** Kennzahl und Methode hinter dem Urteil, z. B. „Ppk · Weibull-Verteilung“; leer bei der Normalverteilung. */
      get basisText() {
        const r = this.result;
        return r && r.evaluation !== 'normal' ? `${this.indexName} · ${this.evaluationName}` : '';
      },
      /** Kennzahl des Urteils. */
      get indexName() { return this.result?.basis === 'ppk' ? 'Ppk' : 'Cpk'; },
      /** Bewertung „fähig“ mit Grenzwert. */
      get interpGoodText() { return this.t('interpGood', { index: this.indexName, limit: limitText(1.33) }); },
      /** Bewertung „bedingt fähig“ mit Grenzwerten. */
      get interpOkText() { return this.t('interpOk', { index: this.indexName, low: limitText(1), limit: limitText(1.33) }); },
      /** Bewertung „nicht fähig“ mit Grenzwert. */
      get interpPoorText() { return this.t('interpPoor', { index: this.indexName, low: limitText(1) }); },

      /**
       * Konfidenzintervall als Text, z. B. „KI 95%: [0.5051; 0.9488]“.
       * @param {Array<number|null>|null} ci
       * @returns {string}
       */
      ciLabel(ci) {
        const r = this.result;
        if (!ci || !r) return '';
        return `${this.t('ci')} ${formatNumber(roundTo(r.confidence * 100, 6), ctx.i18n.getLanguage())}%: [${fmt(ci[0])}; ${fmt(ci[1])}]`;
      },

      /**
       * Zeile „Grenzwert … · Urteil · KI …“ unter Cp und Cpk.
       * @param {string|null} status @param {Array<number|null>|null} ci
       * @returns {string}
       */
      _verdictSub(status, ci) {
        const badge = this.t(BADGE_KEY[status ?? ''] || 'condCapable');
        return `${this.t('threshold')}: ≥ ${limitText(1.33)} · ${badge}${ci ? ` · ${this.ciLabel(ci)}` : ''}`;
      },

      /** Kennzahlen aus den Quantilen einer Verteilung (Pp, Ppk, PPL, PPU). @returns {Kpi[]} */
      _quantileKpis() {
        const r = /** @type {NonNullable<typeof this.result>} */ (this.result);
        const verdict = (/** @type {number} */ v) => capabilityVerdict(v);
        /** @type {Kpi[]} */
        const cells = [];
        if (r.Pp != null) {
          cells.push({ key: 'pp', help: `${HELP}Result.Pp`, mod: KPI_CLASS[verdict(r.Pp)] || '', label: `Pp (${this.t('overallPotential')})`,
            value: fmt(r.Pp), sub: this._verdictSub(verdict(r.Pp), null), subHelp: '' });
        }
        cells.push({ key: 'ppk', help: `${HELP}Result.Ppk`, mod: KPI_CLASS[r.overall] || '', label: `Ppk (${this.t('overallActual')})`,
          value: fmt(r.Ppk ?? NaN), sub: this._verdictSub(r.overall, null), subHelp: '' });
        if (r.PPL != null) {
          cells.push({ key: 'ppl', help: `${HELP}Result.PPL`, mod: '', label: `PPL (${this.t('lower')})`,
            value: fmt(r.PPL), sub: '(x₅₀ − LSL) / (x₅₀ − x₀.₁₃₅)', subHelp: '' });
        }
        if (r.PPU != null) {
          cells.push({ key: 'ppu', help: `${HELP}Result.PPU`, mod: '', label: `PPU (${this.t('upper')})`,
            value: fmt(r.PPU), sub: '(USL − x₅₀) / (x₉₉.₈₆₅ − x₅₀)', subHelp: '' });
        }
        return cells;
      },

      /** Kurzfristige Kennzahlen (Cp, Cpk, CPL, CPU); mit einer Verteilung die aus ihren Quantilen. @returns {Kpi[]} */
      get mainKpis() {
        const r = this.result;
        if (!r) return [];
        if (r.quantiles) return this._quantileKpis();
        /** @type {Kpi[]} */
        const cells = [];
        if (r.Cp != null) {
          cells.push({ key: 'cp', help: `${HELP}Result.Cp`, mod: KPI_CLASS[r.cpStatus ?? ''] || '',
            label: `Cp (${this.t('potential')})`, value: fmt(r.Cp), sub: this._verdictSub(r.cpStatus, r.CpCI),
            subHelp: r.CpCI ? `${HELP}Result.CpCI` : '' });
        }
        cells.push({ key: 'cpk', help: `${HELP}Result.Cpk`, mod: KPI_CLASS[r.cpkStatus] || '',
          label: `Cpk (${this.t('actual')})`, value: fmt(r.Cpk), sub: this._verdictSub(r.cpkStatus, r.CpkCI),
          subHelp: r.CpkCI ? `${HELP}Result.CpkCI` : '' });
        if (r.CPL != null) {
          cells.push({ key: 'cpl', help: `${HELP}Result.CPL`, mod: '',
            label: `CPL (${this.t('lower')})`, value: fmt(r.CPL), sub: `(x̄ − LSL) / 3 ${this.t('sigmaWithinSym')}`, subHelp: '' });
        }
        if (r.CPU != null) {
          cells.push({ key: 'cpu', help: `${HELP}Result.CPU`, mod: '',
            label: `CPU (${this.t('upper')})`, value: fmt(r.CPU), sub: `(USL − x̄) / 3 ${this.t('sigmaWithinSym')}`, subHelp: '' });
        }
        return cells;
      },

      /** Langfristige Kennzahlen (Pp, Ppk, PPM, Sigma-Level). @returns {Kpi[]} */
      get perfKpis() {
        const r = this.result;
        if (!r) return [];
        /** @type {Kpi[]} */
        const cells = [];
        if (r.quantiles) {
          return [
            { key: 'ppm', help: `${HELP}Result.ppmTotal`, label: `PPM (${this.t('defective')})`, value: fmt(r.ppmTotal ?? NaN),
              sub: `${this.t('perMillion')} · ${this.t('ppmObservedShort')} ${fmt(r.ppmObservedTotal ?? NaN, 0)}`, subHelp: '' },
            { key: 'zbench', help: `${HELP}Result.zBenchOverall`, label: this.t('zBenchOverall'), value: fmtZ(zOverall(r)),
              sub: `${this.t('sixSigmaConvention')} ${fmtZ(zOverall(r) + 1.5, 2)}`, subHelp: '' },
          ];
        }
        if (r.Pp != null) {
          cells.push({ key: 'pp', help: `${HELP}Result.Pp`, label: `Pp (${this.t('overallPotential')})`,
            value: fmt(r.Pp), sub: `${this.t('longTerm')}${r.PpCI ? ` · ${this.ciLabel(r.PpCI)}` : ''}`,
            subHelp: r.PpCI ? `${HELP}Result.PpCI` : '' });
        }
        if (r.Ppk != null) {
          cells.push({ key: 'ppk', help: `${HELP}Result.Ppk`, label: `Ppk (${this.t('overallActual')})`,
            value: fmt(r.Ppk), sub: `${this.t('longTerm')}${r.PpkCI ? ` · ${this.ciLabel(r.PpkCI)}` : ''}`,
            subHelp: r.PpkCI ? `${HELP}Result.PpkCI` : '' });
        }
        cells.push({ key: 'ppm', help: `${HELP}Result.ppmTotal`, label: `PPM (${this.t('defective')})`,
          value: fmt(r.ppmTotal ?? NaN),
          sub: `${this.t('perMillion')} · ${this.t('ppmObservedShort')} ${fmt(r.ppmObservedTotal ?? NaN, 0)} · ${this.t('ppmWithinShort')} ${fmt(r.ppmWithinTotal ?? NaN, 0)}`,
          subHelp: '' });
        cells.push({ key: 'sigma', help: `${HELP}Result.sigmaLevel`, label: this.t('sigmaLevel'),
          value: `${fmtZ(r.sigmaLevel ?? NaN)}σ`,
          sub: `${this.t('zBenchOverall')} ${fmtZ(r.zBenchOverall ?? NaN, 2)} · ${this.t('sixSigmaConvention')} ${fmtZ(r.sigmaLevelShifted ?? NaN, 2)}`,
          subHelp: '' });
        return cells;
      },

      /**
       * Name eines Schätzers.
       * @param {string} key
       * @returns {string}
       */
      methodName(key) { return key ? this.t(`withinMethodNames.${key}`) : ''; },

      /**
       * Zahl mit fester Stellenzahl, „–“ ohne Wert.
       * @param {number|null} v @param {number} [d]
       * @returns {string}
       */
      fmt(v, d) { return fmt(v ?? NaN, d); },

      /**
       * Freiheitsgrade mit höchstens zwei Nachkommastellen.
       * @param {number} v
       * @returns {string}
       */
      fmtDf(v) { return fmtDec(v); },

      /** Beschriftung von σ innerhalb mit Schätzer und Grundlage, z. B. „(R̄/d2, k = 25, n̄ = 5, ν = 90)“. */
      get withinLabel() {
        const r = this.result;
        if (!r || r.quantiles) return '';
        const c = r.unbiased;
        const symbol = /** @type {Record<string, string>} */ ({
          pooled: c ? 's_p/c4' : 's_p',
          rbar: 'R̄/d2',
          sbar: c ? 'S̄/c4' : 'S̄',
          averageMR: 'MR̄/d2',
          medianMR: 'MR̃/d4',
          sqrtMSSD: c ? '√MSSD/c4′' : '√MSSD',
        })[r.withinMethod];
        const parts = [symbol];
        if (SUBGROUP_METHODS.includes(r.withinMethod)) {
          parts.push(`k = ${r.subgroupCount}`, `n̄ = ${fmtDec(r.nBar)}`);
        } else if (r.withinMethod !== 'sqrtMSSD') {
          parts.push(`w = ${r.mrSpan}`);
        }
        parts.push(`ν = ${fmtDec(r.withinDf)}`);
        return `${this.t('statStddevWithin')} (${parts.join(', ')})`;
      },

      /** Spalten der Kenngrößentabelle. @returns {StatCol[]} */
      get statCols() {
        const r = this.result;
        if (!r) return [];
        const unit = this.model.params.unit || '';
        const v = (/** @type {number|null} */ x) => `${fmt(x ?? NaN)} ${unit}`;
        return /** @type {StatCol[]} */ ([
          { label: this.t('statN'), help: `${HELP}Result.n`, value: String(r.n) },
          { label: this.t('statMean'), help: `${HELP}Result.xbar`, value: v(r.xbar) },
          r.sigmaWithin === null ? null : { label: this.withinLabel, help: `${HELP}Result.sigmaWithin`, value: v(r.sigmaWithin) },
          { label: this.t('statStddevS'), help: `${HELP}Result.s`, value: v(r.s) },
          { label: this.t('statMin'), help: `${HELP}Result.xmin`, value: v(r.xmin) },
          { label: this.t('statMax'), help: `${HELP}Result.xmax`, value: v(r.xmax) },
          r.hasLsl ? { label: this.t('common.sym.lsl'), help: `${HELP}Result.lsl`, value: v(r.lsl) } : null,
          r.hasUsl ? { label: this.t('common.sym.usl'), help: `${HELP}Result.usl`, value: v(r.usl) } : null,
          r.T != null ? { label: this.t('statTol'), help: `${HELP}Result.T`, value: v(r.T) } : null,
          r.targetVal != null ? { label: this.t('statTarget'), help: `${HELP}Result.targetVal`, value: v(r.targetVal) } : null,
        ].filter(Boolean));
      },

      /** Spalten der zweiten Tabelle: Quantile und Parameter oder die Box-Cox-Skala; leer bei der Normalverteilung. @returns {StatCol[]} */
      get evaluationCols() {
        const r = this.result;
        if (!r) return [];
        const unit = this.model.params.unit || '';
        return evaluationCells(r, this.t).map(([key, label, x]) => ({
          label, help: `${HELP}${CELL_HELP[key] ?? 'Result.fitParams'}`,
          value: key === 'boxcoxLambda' ? fmtLambda(/** @type {number} */ (x)) : `${fmt(/** @type {number} */ (x))}${key.startsWith('quantile') ? ` ${unit}` : ''}`,
        }));
      },

      /** Zeilen der PPM-Tabelle; „—“ für eine fehlende Grenze. @returns {PpmRow[]} */
      get ppmRows() {
        const r = this.result;
        if (!r) return [];
        const cell = (/** @type {number|null} */ x) => (x == null ? '—' : fmt(x, 2));
        return [
          { key: 'observed', label: this.t('ppmRowObserved'), below: cell(r.ppmObservedBelowLsl), above: cell(r.ppmObservedAboveUsl), total: cell(r.ppmObservedTotal) },
          ...(r.ppmWithinTotal === null ? [] : [{ key: 'within', label: this.t('ppmRowWithin'), below: cell(r.ppmWithinBelowLsl), above: cell(r.ppmWithinAboveUsl), total: cell(r.ppmWithinTotal) }]),
          { key: 'overall', label: this.t('ppmRowOverall'), below: cell(r.ppmBelowLsl), above: cell(r.ppmAboveUsl), total: cell(r.ppmTotal) },
        ];
      },

      /**
       * The statistics table for the table menu; `null` without a result.
       * @returns {import('../../../core/table-export/descriptor.js').TableDescriptor|null}
       */
      statsTableExport() {
        return linkable(statsTable(this.result, this.t, this.withinLabel), { table: 'stats', params: {} });
      },

      /**
       * The capability indices for the table menu of the cards; `null` without a result.
       * @returns {import('../../../core/table-export/descriptor.js').TableDescriptor|null}
       */
      indicesTableExport() { return linkable(indicesTable(this.result, this.t), { table: 'indices', params: {} }); },

      /**
       * The PPM table for the table menu; `null` without a result.
       * @returns {import('../../../core/table-export/descriptor.js').TableDescriptor|null}
       */
      ppmTableExport() { return linkable(ppmTable(this.result, this.t), { table: 'ppm', params: {} }); },

      /**
       * Lage, Streuung und Grenzen, mit denen Cp und Cpk gerechnet sind: bei Box-Cox
       * die der transformierten Skala. `null` mit einer Verteilung.
       */
      get formula() {
        const r = this.result;
        if (!r || r.quantiles) return null;
        const { xbar, s, sigmaWithin, lsl, usl } = r.transformed ?? r;
        const twoSided = lsl !== null && usl !== null;
        return { xbar, s, sigmaWithin, lsl, usl, twoSided, hasUsl: usl !== null, T: twoSided ? usl - lsl : null };
      },
      /** Box-Cox mit dem verwendeten λ als Formel; leer ohne. */
      get boxcoxLine() {
        const lambda = this.result?.transformed?.lambda;
        if (lambda === undefined) return '';
        return lambda === 0 ? 'y = ln x (λ = 0)' : `y = (x^λ − 1) / λ, λ = ${fmtLambda(lambda)}`;
      },
      /** Die Rechnung aus den Quantilen, eine Zeile je Kennzahl. @returns {{ name: string, text: string, value: string }[]} */
      get quantileLines() {
        const r = this.result;
        if (!r?.quantiles) return [];
        const { low, median, high } = r.quantiles;
        const [l, m, h] = [fmt(low), fmt(median), fmt(high)];
        const lines = [];
        if (r.Pp != null) lines.push({ name: 'Pp', text: ` = (USL − LSL) / (x₉₉.₈₆₅ − x₀.₁₃₅) = ${fmt(r.T ?? NaN)} / (${h} − ${l}) = `, value: fmt(r.Pp) });
        if (r.PPL != null) lines.push({ name: 'PPL', text: ` = (x₅₀ − LSL) / (x₅₀ − x₀.₁₃₅) = (${m} − ${fmt(r.lsl ?? NaN)}) / (${m} − ${l}) = `, value: fmt(r.PPL) });
        if (r.PPU != null) lines.push({ name: 'PPU', text: ` = (USL − x₅₀) / (x₉₉.₈₆₅ − x₅₀) = (${fmt(r.usl ?? NaN)} − ${m}) / (${h} − ${m}) = `, value: fmt(r.PPU) });
        if (r.PPL != null && r.PPU != null) lines.push({ name: 'Ppk', text: ' = min(PPU, PPL) = ', value: fmt(r.Ppk ?? NaN) });
        return lines;
      },
      /** Überschrift der Quantile mit ihren Werten. */
      get quantileText() {
        const q = this.result?.quantiles;
        return q ? `${this.t('formulaQuantiles', { name: this.evaluationName })} x₀.₁₃₅ = ${fmt(q.low)}, x₅₀ = ${fmt(q.median)}, x₉₉.₈₆₅ = ${fmt(q.high)}` : '';
      },

      /** Formelzeile Z.bench = −Φ⁻¹(p(< LSL) + p(> USL)) = Wert. */
      get zBenchLine() {
        const r = this.result;
        if (!r) return '';
        const parts = [r.hasLsl && !r.lslNatural ? 'p(< LSL)' : null, r.hasUsl ? 'p(> USL)' : null].filter(Boolean).join(' + ');
        return `Z.bench = −Φ⁻¹(${parts}) = −Φ⁻¹(${fmtFraction((r.ppmWithinTotal ?? r.ppmTotal ?? NaN) / 1e6)}) = ${fmtZ(r.zBenchWithin ?? zOverall(r))}`;
      },

      /** Konfiguration des Histogramms; `null` ohne Ergebnis. */
      get chart() {
        const r = this.result;
        if (!r) return null;
        const density = densityCurve(r, this.evaluationName);
        return {
          data: this.values,
          allowLogX: true,
          showNormalCurve: r.evaluation === 'normal',
          densityCurves: density ? [density] : [], // always set: chart updates merge, a missing key would keep the last curve
          barColor: 'var(--color-accent)',
          normalCurveColor: 'var(--color-info)',
          showLegend: true,
          moduleRefLines: specRefLines(/** @type {any} */ (r), this.t),
        };
      },
      /** Überschrift des Histogramms. */
      get histogramTitle() { return this.t(this.result?.evaluation === 'normal' ? 'histTitle' : 'histTitleDensity'); },
      /** Das Wahrscheinlichkeitsnetz zum aktuellen Ergebnis; `null` ohne. Eingefroren, damit Alpine die Punkte nicht einzeln beobachtet. */
      probabilityConfig() {
        const r = this.result;
        if (!r) return null;
        return Object.freeze({
          xLabel: this.scaleName, yLabel: this.t('probYLabel'), showLegend: false,
          series: [{ name: this.model.params.name || this.t('histogramXLabel'), key: 'values', values: probabilityValues(this.values, r), color: 'var(--color-accent)' }],
        });
      },
      /** Die Regelkarten zum aktuellen Ergebnis auf der Skala des Wahrscheinlichkeitsnetzes; `null` ohne. Eingefroren wie das Netz. */
      controlChartsConfig() {
        const r = this.result;
        const charts = chartsOf(this.model, readerOf(this.model, ctx.source), r);
        if (!r || !charts) return null;
        const subcharts = /** @type {any} */ (getChartType(charts.chartType)).subcharts;
        const { signals = [], signalsDispersion = [] } = this.analysis?.stability ?? {};
        const lang = ctx.i18n.getLanguage();
        const view = (/** @type {import('../domain/stability.js').Subchart} */ chart, /** @type {number} */ k, /** @type {number[]} */ violations) => ({
          title: this.t(`controlChartNames.${subcharts[k].id}`),
          config: Object.freeze({
            values: chart.values,
            // One entry stands for all points: a flat line instead of steps.
            ...Object.fromEntries(LIMIT_KEYS.map((key) => [key, chart[key].every((v) => v === chart[key][0]) ? [chart[key][0]] : chart[key]])),
            violationIndices: violations,
            xLabel: this.t(charts.chartType === 'i-mr' ? 'controlChartXValue' : 'controlChartXSubgroup'),
            yLabel: k === 0 && (r.transformed || r.quantiles) ? this.scaleName : subcharts[k].yLabel[lang] ?? subcharts[k].yLabel.en,
            showLegend: false,
          }),
        });
        return Object.freeze({ location: view(charts.first, 0, signals), dispersion: view(charts.second, 1, signalsDispersion) });
      },
      /** Skala von Netz und Regelkarten: Messwert, transformierter Wert oder z-Wert. */
      get scaleName() {
        const r = this.result;
        if (r?.transformed) return this.t('probXBoxcox', { value: fmtLambda(r.transformed.lambda) });
        return r?.quantiles ? this.t('probXDistribution', { name: this.evaluationName }) : this.t('histogramXLabel');
      },
      /** Schlüssel der Editor-Einstellungen in den alten `chartEdits`. */
      get legacyEditKey() { return 'histogram'; },

      /**
       * Auswertung wählen; λ und die Schätzer-Angaben behalten ihre Werte.
       * @param {Event} event
       * @returns {void}
       */
      evaluationChanged(event) {
        const value = /** @type {HTMLSelectElement} */ (event.target).value;
        setFields(this.model, { params: { ...this.model.params, evaluation: /** @type {any} */ (value) } });
      },

      /**
       * Schätzer wählen.
       * @param {Event} event
       * @returns {void}
       */
      withinMethodChanged(event) {
        const value = /** @type {HTMLSelectElement} */ (event.target).value;
        setFields(this.model, { params: { ...this.model.params, withinMethod: /** @type {any} */ (value) } });
      },
    };
  },
});
